package audio

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/models"
	"github.com/takuphilchan/offgrid-llm/internal/resource"
)

// SpeechProfile separates package compatibility from successful inference. A
// catalog architecture does not imply that its adapter is installed or tested.
type SpeechProfile struct {
	ID           string                   `json:"id"`
	Revision     string                   `json:"revision"`
	Name         string                   `json:"name"`
	Architecture string                   `json:"architecture"`
	Adapter      string                   `json:"adapter"`
	Capabilities []models.ModelCapability `json:"capabilities"`
	Languages    []string                 `json:"languages"`
	Voices       []models.PackageVoice    `json:"voices,omitempty"`
	Available    bool                     `json:"available"`
	SmokeTested  bool                     `json:"smoke_tested"`
	Issue        string                   `json:"issue,omitempty"`
	manifest     *models.ModelPackageManifest
	dir          string
}

// PackageRuntime is the single architecture router for managed speech packages.
// Installation remains in PackageStore. Native ASR/TTS may retain a bounded
// pair of workers under verified package leases, avoiding repeated USB reads.
// Idle expiry, pressure, replacement, cancellation and shutdown release them.
type PackageRuntime struct {
	store         *models.PackageStore
	root, dataDir string
	legacy        *Engine
	gate          chan struct{}
	engine        *Engine
	key           string
	release       func()
	standby       *nativeSpeechLease
	idle          *time.Timer
	closed        bool
	generation    uint64
	mu            sync.Mutex
	smoke         map[string]bool
	modules       map[string]bool
	probeAt       time.Time
}

type nativeSpeechLease struct {
	engine  *Engine
	key     string
	release func()
}

func (p *PackageRuntime) dropStandby() {
	if p.standby != nil {
		p.standby.engine.Close()
		p.standby.release()
		p.standby = nil
	}
}

func (p *PackageRuntime) switchNativeLease(key, architecture string) bool {
	if p.engine == nil || nativeSpeechMemoryPressure() || (architecture != "whisper" && architecture != "piper") {
		return false
	}
	// Only park the opposite bounded native capability. Other architectures
	// continue to unload before loading another model.
	opposite := architecture == "whisper" && p.engine.runtime.PiperModelPath != "" || architecture == "piper" && p.engine.runtime.WhisperModelPath != ""
	if !opposite {
		return false
	}
	current := &nativeSpeechLease{p.engine, p.key, p.release}
	if p.standby != nil && p.standby.key == key {
		p.engine, p.key, p.release = p.standby.engine, p.standby.key, p.standby.release
	} else {
		p.dropStandby()
		p.engine, p.key, p.release = nil, "", nil
	}
	p.standby = current
	return true
}

func NewPackageRuntime(store *models.PackageStore, root, dataDir string, legacy *Engine) *PackageRuntime {
	return &PackageRuntime{store: store, root: root, dataDir: dataDir, legacy: legacy, gate: make(chan struct{}, 1), smoke: map[string]bool{}}
}

func speechPython() string {
	if p := os.Getenv("OFFGRID_SPEECH_PYTHON"); p != "" {
		return p
	}
	return "python3"
}

func (p *PackageRuntime) pythonModules(ctx context.Context) map[string]bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	if time.Since(p.probeAt) < time.Minute {
		return p.modules
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	// Probe module metadata without importing inference libraries or loading models.
	cmd := exec.CommandContext(ctx, speechPython(), "-c", speechModuleProbe)
	var found map[string]bool
	b, err := cmd.Output()
	if err != nil || json.Unmarshal(b, &found) != nil || found == nil {
		// A cancelled/failed probe is operational, not measured incompatibility.
		// Do not poison readiness for a minute after a user cancels setup.
		return nil
	}
	p.modules, p.probeAt = found, time.Now()
	return found
}

func (p *PackageRuntime) Profiles(ctx context.Context) ([]SpeechProfile, error) {
	states, err := p.store.List()
	if err != nil {
		return nil, err
	}
	profiles := p.profilesForStates(ctx, states)
	if profile := p.systemVoiceProfile(); profile != nil {
		profiles = append(profiles, *profile)
	}
	return profiles, nil
}

func (p *PackageRuntime) systemVoiceProfile() *SpeechProfile {
	if !systemVoiceAvailable() {
		return nil
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	return &SpeechProfile{ID: systemVoiceID, Revision: "1", Name: "macOS system voice", Architecture: "macos-speech", Adapter: "macos-say", Capabilities: []models.ModelCapability{models.CapabilitySynthesis}, Available: true, SmokeTested: p.smoke[systemVoiceID]}
}

func (p *PackageRuntime) profilesForStates(ctx context.Context, states []models.PackageState) []SpeechProfile {
	var modules map[string]bool
	profiles := []SpeechProfile{}
	for _, state := range states {
		m := state.Manifest
		if m == nil {
			continue
		}
		profile := SpeechProfile{ID: m.ID, Revision: m.Revision, Name: m.Name, Architecture: m.Architecture, Adapter: m.Runtime.Adapter, Languages: m.Languages, Voices: m.Voices, manifest: m, dir: filepath.Join(p.root, models.PackageDirectory, m.ID, m.Revision)}
		// This HTTP adapter does file recognition and complete WAV chunks; model
		// claims of native streaming do not enable a streaming service contract.
		for _, capability := range m.Capabilities {
			if capability == models.CapabilityTranscription || capability == models.CapabilitySynthesis {
				profile.Capabilities = append(profile.Capabilities, capability)
			}
		}
		switch {
		case !state.Installed || state.Integrity == "failed":
			profile.Issue = "Model package needs verification or repair."
		case m.Validate() != nil:
			profile.Issue = "Model package manifest is incompatible."
		default:
			switch m.Architecture {
			case "whisper":
				profile.Available = p.legacy.HasWhisperBinary()
				if !profile.Available {
					profile.Issue = "Install the whisper.cpp speech runtime for this model."
				}
			case "piper":
				profile.Available = p.legacy.HasPiperBinary()
				if !profile.Available {
					profile.Issue = "Install the Piper speech runtime for this model."
				}
			case "kokoro":
				if modules == nil {
					modules = p.pythonModules(ctx)
				}
				profile.Available = kokoroRuntimeAvailable(modules, *m)
				if !profile.Available {
					profile.Issue = "Kokoro needs sherpa-onnx 1.12.20 or 2.0.0 and soundfile; 2.0.0 also requires package lexicons."
				}
				if _, err := kokoroConfig(profile); err != nil {
					profile.Available = false
					profile.Issue = err.Error()
				}
			case "qwen3-asr", "qwen3-tts":
				if modules == nil {
					modules = p.pythonModules(ctx)
				}
				module := "qwen_asr"
				if m.Architecture == "qwen3-tts" {
					module = "qwen_tts"
				}
				profile.Available = modules[module]
				if !profile.Available {
					profile.Issue = "Install the matching " + m.Runtime.Adapter + " speech runtime for this model."
				}
				if m.Architecture == "qwen3-tts" && !SupportsQwenDirectSpeech(profile.dir) {
					profile.Available = false
					profile.Issue = "Response playback requires Qwen CustomVoice. Base requires reference audio; Base and VoiceDesign are not supported for read-aloud."
				}
			default:
				profile.Issue = "This build has no executable " + m.Runtime.Adapter + " adapter for " + m.Architecture + ". Installed files are preserved; select a supported runtime/model."
			}
		}
		p.mu.Lock()
		profile.SmokeTested = p.smoke[m.ID+"/"+m.Revision]
		p.mu.Unlock()
		profiles = append(profiles, profile)
	}
	// Starter kits provide explicit lightweight defaults. Ordering influences
	// only Automatic; named selections still follow the existing strict resolver.
	preferredASR, preferredTTS := os.Getenv("OFFGRID_DEFAULT_ASR"), os.Getenv("OFFGRID_DEFAULT_TTS")
	sort.SliceStable(profiles, func(i, j int) bool {
		preferred := func(profile SpeechProfile) bool {
			key := profile.ID + "@" + profile.Revision
			return key == preferredASR || key == preferredTTS
		}
		return preferred(profiles[i]) && !preferred(profiles[j])
	})
	return profiles
}

// AdapterAvailable is a lightweight pre-download runtime inspection. A true
// result is not model compatibility or a successful inference claim.
func (p *PackageRuntime) AdapterAvailable(ctx context.Context, adapter string) bool {
	switch adapter {
	case "whisper.cpp":
		return p.legacy.HasWhisperBinary()
	case "piper":
		return p.legacy.HasPiperBinary()
	case "qwen3-asr":
		return p.pythonModules(ctx)["qwen_asr"]
	case "qwen3-tts":
		return p.pythonModules(ctx)["qwen_tts"]
	default:
		return false
	}
}

// RuntimeAvailable also checks architecture: installing sherpa for Kokoro does
// not implement the streaming Zipformer adapter.
func (p *PackageRuntime) RuntimeAvailable(ctx context.Context, manifest models.ModelPackageManifest) bool {
	if manifest.Runtime.Adapter == "sherpa-onnx" {
		if manifest.Architecture != "kokoro" {
			return false
		}
		modules := p.pythonModules(ctx)
		return kokoroRuntimeAvailable(modules, manifest)
	}
	return p.AdapterAvailable(ctx, manifest.Runtime.Adapter)
}

func matchesSpeechModel(profile SpeechProfile, requested string) bool {
	if requested == profile.ID || requested == profile.ID+"@"+profile.Revision || requested == profile.Name {
		return true
	}
	if profile.manifest == nil {
		return false
	}
	for _, artifact := range profile.manifest.Artifacts {
		if artifact.Source != nil && strings.TrimPrefix(artifact.Source.Repository, "https://huggingface.co/") == requested {
			return true
		}
	}
	return false
}

func (p *PackageRuntime) selectProfile(ctx context.Context, requested string, capability models.ModelCapability) (*SpeechProfile, error) {
	if id, revision, pinned := strings.Cut(requested, "@"); id == systemVoiceID {
		profile := p.systemVoiceProfile()
		if profile == nil || capability != models.CapabilitySynthesis || pinned && revision != profile.Revision {
			return nil, fmt.Errorf("selected macOS speech profile is unavailable")
		}
		return profile, nil
	}
	var profiles []SpeechProfile
	// The UI has already selected an exact package revision. Opening every
	// other voice on removable media puts inventory I/O in every speech turn.
	if id, revision, pinned := strings.Cut(requested, "@"); pinned {
		state, err := p.store.Lookup(id, revision)
		if err != nil {
			return nil, err
		}
		if state != nil {
			if state.Manifest == nil {
				return nil, fmt.Errorf("selected speech package needs verification or repair")
			}
			profiles = p.profilesForStates(ctx, []models.PackageState{*state})
		}
	}
	if profiles == nil {
		var err error
		profiles, err = p.Profiles(ctx)
		if err != nil {
			return nil, err
		}
	}
	var unavailable string
	for _, profile := range profiles {
		matches := requested != "" && matchesSpeechModel(profile, requested)
		if requested != "" && !matches {
			continue
		}
		if !slices.Contains(profile.Capabilities, capability) {
			if matches {
				return nil, fmt.Errorf("selected model does not support %s", capability)
			}
			continue
		}
		if profile.Available {
			return &profile, nil
		}
		if matches {
			return nil, fmt.Errorf("%s", profile.Issue)
		}
		if unavailable == "" {
			unavailable = profile.Issue
		}
	}
	// Named legacy models still use legacy lookup; never silently use another
	// managed model when an explicit model ID was supplied.
	if requested == "" && unavailable != "" {
		legacyReady := p.legacy.IsASRAvailable()
		if capability == models.CapabilitySynthesis {
			legacyReady = p.legacy.IsTTSAvailable()
		}
		if !legacyReady {
			return nil, fmt.Errorf("%s", unavailable)
		}
	}
	return nil, nil
}

func (p *PackageRuntime) unload() {
	p.dropStandby()
	if p.idle != nil {
		p.idle.Stop()
		p.idle = nil
	}
	if p.engine != nil {
		p.engine.Close()
		p.engine = nil
	}
	if p.release != nil {
		p.release()
		p.release = nil
	}
	p.key = ""
}

func (p *PackageRuntime) Close() {
	p.gate <- struct{}{}
	defer func() { <-p.gate }()
	p.closed = true
	p.unload()
}

func (p *PackageRuntime) withEngine(ctx context.Context, model string, capability models.ModelCapability, prepareOnly bool, run func(context.Context, *Engine, bool) error) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	select {
	case p.gate <- struct{}{}:
	case <-ctx.Done():
		return ctx.Err()
	}
	defer func() { <-p.gate }()
	if p.closed {
		return fmt.Errorf("speech service is shutting down")
	}
	profile, err := p.selectProfile(ctx, model, capability)
	if err != nil {
		return err
	}
	if prepareOnly && (profile == nil || profile.Architecture != "whisper" || nativeSpeechMemoryPressure()) {
		return nil
	}
	if profile != nil && profile.manifest == nil && profile.ID == systemVoiceID {
		err := run(ctx, &Engine{systemVoice: true}, true)
		if err == nil {
			p.mu.Lock()
			p.smoke[systemVoiceID] = true
			p.mu.Unlock()
		}
		return err
	}
	p.generation++
	generation := p.generation
	if p.idle != nil {
		p.idle.Stop()
	}
	if profile == nil {
		p.unload()
		return run(ctx, p.legacy, false)
	}
	key := profile.ID + "/" + profile.Revision
	if p.key != key {
		if !p.switchNativeLease(key, profile.Architecture) {
			p.unload()
		}
	}
	if p.key != key {
		_, release, err := p.store.Acquire(ctx, profile.ID, profile.Revision, "speech playback/transcription")
		if err != nil {
			p.unload()
			return fmt.Errorf("verify speech package: %w", err)
		}
		cfg := Config{DataDir: p.dataDir, WhisperPath: p.legacy.whisperPath, PiperPath: p.legacy.piperPath}
		switch profile.Architecture {
		case "qwen3-asr":
			cfg.Runtime.ASRModelDir = profile.dir
		case "qwen3-tts":
			cfg.Runtime.TTSModelDir = profile.dir
		case "kokoro":
			cfg.Runtime.TTSModelDir = profile.dir
			cfg.Runtime.Kokoro, err = kokoroConfig(*profile)
			if err != nil {
				release()
				return err
			}
		case "whisper", "piper":
			for _, artifact := range profile.manifest.Artifacts {
				path := filepath.Join(profile.dir, filepath.FromSlash(artifact.Path))
				if artifact.Role == "weights" {
					if profile.Architecture == "whisper" {
						cfg.Runtime.WhisperModelPath = path
					} else {
						cfg.Runtime.PiperModelPath = path
					}
				}
				if artifact.Role == "config" {
					cfg.Runtime.PiperConfigPath = path
				}
			}
		default:
			release()
			return fmt.Errorf("speech adapter is unavailable")
		}
		engine, err := NewEngine(cfg)
		if err != nil {
			release()
			p.unload()
			return err
		}
		p.engine, p.key, p.release = engine, key, release
	}
	err = run(ctx, p.engine, true)
	if err != nil {
		p.unload()
		return err
	}
	if !prepareOnly {
		p.mu.Lock()
		p.smoke[key] = true
		p.mu.Unlock()
	}
	if nativeSpeechMemoryPressure() {
		p.unload()
		return nil
	}
	// Keep short follow-up chunks warm, then release memory and the package lease.
	p.watchNativeIdle(key, generation, time.Now().Add(30*time.Second))
	return nil
}

func nativeSpeechMemoryPressure() bool {
	memory, err := resource.DetectMemoryResources()
	return err == nil && memory.AvailableHostMemoryMB() < 1024
}

func (p *PackageRuntime) watchNativeIdle(key string, generation uint64, expires time.Time) {
	p.idle = time.AfterFunc(min(5*time.Second, max(time.Millisecond, time.Until(expires))), func() {
		select {
		case p.gate <- struct{}{}:
			defer func() { <-p.gate }()
			if p.key == key && p.generation == generation {
				if !time.Now().Before(expires) || nativeSpeechMemoryPressure() {
					p.unload()
				} else {
					p.watchNativeIdle(key, generation, expires)
				}
			}
		default:
		}
	})
}

func (p *PackageRuntime) Speak(ctx context.Context, req SpeechRequest) (io.Reader, error) {
	if req.Model == "tts-1" {
		req.Model = ""
	}
	if req.ResponseFormat != "" && req.ResponseFormat != "wav" {
		return nil, fmt.Errorf("speech output supports WAV only")
	}
	if len(strings.TrimSpace(req.Input)) == 0 || len(req.Input) > 12000 {
		return nil, fmt.Errorf("speech input must contain 1 to 12000 bytes of text")
	}
	var out io.Reader
	err := p.withEngine(ctx, req.Model, models.CapabilitySynthesis, false, func(ctx context.Context, e *Engine, managed bool) (err error) {
		if managed {
			req.Model = ""
		}
		out, err = e.SpeakContext(ctx, req)
		return err
	})
	return out, err
}

func (p *PackageRuntime) Transcribe(ctx context.Context, req TranscriptionRequest) (*TranscriptionResponse, error) {
	if req.Model == "whisper-1" {
		req.Model = ""
	}
	var out *TranscriptionResponse
	err := p.withEngine(ctx, req.Model, models.CapabilityTranscription, false, func(ctx context.Context, e *Engine, managed bool) (err error) {
		if managed {
			req.Model = ""
		}
		out, err = e.TranscribeContext(ctx, req)
		return err
	})
	return out, err
}

// PrepareTranscription starts loading the selected worker during explicit Talk
// capture. The same gate, verified lease and idle expiry own the first request.
func (p *PackageRuntime) PrepareTranscription(ctx context.Context, model string) error {
	return p.withEngine(ctx, model, models.CapabilityTranscription, true, func(ctx context.Context, e *Engine, _ bool) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if e.nativeASR == nil || e.nativeASR.proc != nil {
			return nil
		}
		return e.nativeASR.start(e.runtime.WhisperModelPath)
	})
}
