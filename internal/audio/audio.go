// Package audio provides speech-to-text (ASR) and text-to-speech (TTS) capabilities
// using whisper.cpp for ASR and Piper for TTS, both running fully offline.
package audio

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
)

// RuntimeConfig describes an optional managed speech runtime.  The legacy
// whisper.cpp/Piper paths remain supported, while managed packages are routed
// through the supervised worker instead of being treated as arbitrary binaries.
type RuntimeConfig struct {
	PythonPath       string
	ASRModelDir      string
	TTSModelDir      string
	WhisperModelPath string
	PiperModelPath   string
	PiperConfigPath  string
	Kokoro           *KokoroConfig
}

// Engine manages audio transcription and synthesis
type Engine struct {
	mu sync.RWMutex

	// Whisper settings (ASR)
	whisperPath  string
	whisperModel string
	whisperDir   string

	// Piper settings (TTS)
	piperPath  string
	piperModel string
	piperDir   string

	// General settings
	dataDir     string
	tempDir     string
	sampleRate  int
	runtime     RuntimeConfig
	worker      *managedWorker
	nativeASR   *nativeWhisper
	nativeTTS   *nativePiper
	systemVoice bool
}

// Config holds audio engine configuration
type Config struct {
	DataDir      string        `json:"data_dir" yaml:"data_dir"`
	WhisperPath  string        `json:"whisper_path" yaml:"whisper_path"`
	WhisperModel string        `json:"whisper_model" yaml:"whisper_model"`
	PiperPath    string        `json:"piper_path" yaml:"piper_path"`
	PiperModel   string        `json:"piper_model" yaml:"piper_model"`
	SampleRate   int           `json:"sample_rate" yaml:"sample_rate"`
	Runtime      RuntimeConfig `json:"runtime" yaml:"runtime"`
}

// TranscriptionRequest represents a speech-to-text request
type TranscriptionRequest struct {
	File           io.Reader `json:"-"`
	Filename       string    `json:"filename"`
	Model          string    `json:"model"`           // whisper model: tiny, base, small, medium, large
	Language       string    `json:"language"`        // language code: en, es, fr, etc.
	Prompt         string    `json:"prompt"`          // optional prompt to guide transcription
	ResponseFormat string    `json:"response_format"` // json, text, srt, vtt
	Temperature    float64   `json:"temperature"`
}

// TranscriptionResponse represents the transcription result
type TranscriptionResponse struct {
	Text     string    `json:"text"`
	Language string    `json:"language,omitempty"`
	Duration float64   `json:"duration,omitempty"`
	Segments []Segment `json:"segments,omitempty"`
}

// Segment represents a transcription segment with timing
type Segment struct {
	ID    int     `json:"id"`
	Start float64 `json:"start"`
	End   float64 `json:"end"`
	Text  string  `json:"text"`
}

// SpeechRequest represents a text-to-speech request
type SpeechRequest struct {
	Input          string  `json:"input"`           // Text to synthesize
	Model          string  `json:"model"`           // TTS model (piper model name)
	Voice          string  `json:"voice"`           // Voice name
	ResponseFormat string  `json:"response_format"` // mp3, wav, opus, flac
	Speed          float64 `json:"speed"`           // Speed multiplier (0.25 to 4.0)
}

// VoiceInfo represents available voice information
type VoiceInfo struct {
	Name        string   `json:"name"`
	Model       string   `json:"model"`
	Language    string   `json:"language"`
	Gender      string   `json:"gender"`
	SampleRate  int      `json:"sample_rate"`
	Description string   `json:"description"`
	Quality     string   `json:"quality"` // low, medium, high
	Styles      []string `json:"styles,omitempty"`
}

// NewEngine creates a new audio engine
func NewEngine(cfg Config) (*Engine, error) {
	if cfg.DataDir == "" {
		homeDir, _ := os.UserHomeDir()
		cfg.DataDir = filepath.Join(homeDir, ".offgrid-llm", "audio")
	}

	if cfg.SampleRate == 0 {
		cfg.SampleRate = 22050 // Default for Piper
	}

	e := &Engine{
		dataDir:      cfg.DataDir,
		whisperPath:  cfg.WhisperPath,
		whisperModel: cfg.WhisperModel,
		whisperDir:   filepath.Join(cfg.DataDir, "whisper"),
		piperPath:    cfg.PiperPath,
		piperModel:   cfg.PiperModel,
		piperDir:     filepath.Join(cfg.DataDir, "piper"),
		tempDir:      filepath.Join(cfg.DataDir, "temp"),
		sampleRate:   cfg.SampleRate,
		runtime:      cfg.Runtime,
	}
	if e.runtime.PythonPath == "" {
		e.runtime.PythonPath = os.Getenv("OFFGRID_SPEECH_PYTHON")
		if e.runtime.PythonPath == "" {
			e.runtime.PythonPath = "python3"
		}
	}
	if e.runtime.ASRModelDir != "" || e.runtime.TTSModelDir != "" {
		e.worker = newManagedWorker(e.runtime)
	}

	// Create directories
	for _, dir := range []string{e.dataDir, e.whisperDir, e.piperDir, e.tempDir} {
		if err := os.MkdirAll(dir, 0755); err != nil {
			return nil, fmt.Errorf("failed to create directory %s: %w", dir, err)
		}
	}

	// Auto-detect binaries if not specified
	if e.whisperPath == "" {
		e.whisperPath = e.findWhisper()
	}
	// Only managed packages retain native model memory. Legacy installations
	// keep their existing CLI behavior and need no new executable.
	if e.runtime.WhisperModelPath != "" {
		// Keep the small conversation model warm without retaining multi-GB
		// recognition models beside Chat on memory-constrained computers.
		if info, err := os.Stat(e.runtime.WhisperModelPath); err == nil && info.Size() <= 512<<20 {
			e.nativeASR = newNativeWhisper(e.whisperPath)
		}
	}
	if e.piperPath == "" {
		e.piperPath = e.findPiper()
	}
	if e.runtime.PiperModelPath != "" && e.piperPath != "" {
		e.nativeTTS = newNativePiper(e.piperPath)
	}

	return e, nil
}

// HasWhisperBinary checks if whisper binary is available
func (e *Engine) HasWhisperBinary() bool {
	return e.whisperPath != ""
}

// HasPiperBinary checks if piper binary is available
func (e *Engine) HasPiperBinary() bool {
	return e.piperPath != ""
}

// HasManagedRuntime reports whether this engine was bound to an installed
// managed speech package. The server uses it to refresh the binding after a
// package download without requiring a service restart.
func (e *Engine) HasManagedRuntime() bool {
	return e != nil && e.worker != nil && (e.runtime.ASRModelDir != "" || e.runtime.TTSModelDir != "")
}

// IsASRAvailable checks if speech-to-text is available
func (e *Engine) IsASRAvailable() bool {
	if e.worker != nil && e.runtime.ASRModelDir != "" {
		return e.worker.available("asr", e.runtime.ASRModelDir)
	}
	return e.whisperPath != "" && e.hasWhisperModel()
}

// IsTTSAvailable checks if text-to-speech is available
func (e *Engine) IsTTSAvailable() bool {
	if e.worker != nil && e.runtime.TTSModelDir != "" {
		if e.runtime.Kokoro != nil {
			return e.worker.available("kokoro", e.runtime.TTSModelDir)
		}
		return e.worker.available("tts", e.runtime.TTSModelDir)
	}
	return e.piperPath != "" && e.hasPiperModel()
}

// hasWhisperModel checks if a whisper model is available
func (e *Engine) hasWhisperModel() bool {
	if e.runtime.WhisperModelPath != "" {
		_, err := os.Stat(e.runtime.WhisperModelPath)
		return err == nil
	}
	model := e.whisperModel
	if model == "" {
		model = "base.en"
	}

	// Check for model file
	patterns := []string{
		filepath.Join(e.whisperDir, "ggml-"+model+".bin"),
		filepath.Join(e.whisperDir, model+".bin"),
	}

	for _, pattern := range patterns {
		if _, err := os.Stat(pattern); err == nil {
			return true
		}
	}

	return false
}

// hasPiperModel checks if a piper model is available
func (e *Engine) hasPiperModel() bool {
	if e.runtime.PiperModelPath != "" {
		_, err := os.Stat(e.runtime.PiperModelPath)
		return err == nil
	}
	model := e.piperModel
	if model == "" {
		model = "en_US-amy-medium"
	}

	// Check for model file
	patterns := []string{
		filepath.Join(e.piperDir, model+".onnx"),
		filepath.Join(e.piperDir, "voices", model+".onnx"),
	}

	for _, pattern := range patterns {
		if _, err := os.Stat(pattern); err == nil {
			return true
		}
	}

	return false
}

// Transcribe converts speech to text using Whisper
func (e *Engine) Transcribe(req TranscriptionRequest) (*TranscriptionResponse, error) {
	return e.TranscribeContext(context.Background(), req)
}

func (e *Engine) TranscribeContext(ctx context.Context, req TranscriptionRequest) (*TranscriptionResponse, error) {
	e.mu.RLock()
	defer e.mu.RUnlock()
	if e.worker != nil && e.runtime.ASRModelDir != "" {
		return e.worker.transcribe(ctx, req, e.runtime.ASRModelDir)
	}

	if !e.IsASRAvailable() {
		return nil, fmt.Errorf("ASR not available: whisper not found or no model installed")
	}
	if e.nativeASR != nil && (req.Filename == "" || strings.EqualFold(filepath.Ext(req.Filename), ".wav")) {
		reader := bufio.NewReader(req.File)
		header, _ := reader.Peek(44)
		req.File = reader
		if nativeWhisperWAV(header) {
			return e.nativeASR.transcribe(ctx, req, e.runtime.WhisperModelPath)
		}
	}

	// Get the original filename extension to determine format
	ext := ".wav"
	if req.Filename != "" {
		ext = filepath.Ext(req.Filename)
		if ext == "" {
			ext = ".wav"
		}
	}

	// Save audio to temp file with original extension
	tempFile, err := os.CreateTemp(e.tempDir, "audio-*"+ext)
	if err != nil {
		return nil, fmt.Errorf("failed to create temp file: %w", err)
	}
	tempPath := tempFile.Name()
	defer os.Remove(tempPath)

	if _, err := io.Copy(tempFile, req.File); err != nil {
		tempFile.Close()
		return nil, fmt.Errorf("failed to write audio: %w", err)
	}
	tempFile.Close()

	// Convert to WAV if not already WAV (whisper works best with 16kHz WAV)
	wavPath := tempPath
	if ext != ".wav" {
		wavPath = tempPath + ".wav"
		defer os.Remove(wavPath)

		// Try ffmpeg conversion
		ffmpegPath, _ := exec.LookPath("ffmpeg")
		if ffmpegPath != "" {
			cmd := exec.CommandContext(ctx, ffmpegPath, "-nostdin", "-protocol_whitelist", "file,pipe", "-y", "-i", tempPath, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", wavPath)
			if err := cmd.Run(); err != nil {
				// Fallback: try using the original file directly
				wavPath = tempPath
			}
		} else {
			// No ffmpeg, try using original file directly (whisper may still work)
			wavPath = tempPath
		}
	}

	// Build whisper command
	model := req.Model
	if model == "" {
		model = e.whisperModel
	}
	if model == "" {
		model = "base.en"
	}

	modelPath := e.findModelPath(model)
	if modelPath == "" {
		return nil, fmt.Errorf("whisper model not found: %s", model)
	}

	numCPU := availableWhisperThreads()

	args := []string{
		"-m", modelPath,
		"-f", wavPath,
		"-oj", // Output JSON
		"-of", tempPath + "-transcript",
		"-t", fmt.Sprintf("%d", numCPU), // Use multiple threads
	}

	language := req.Language
	if language == "" {
		language = "auto"
	}
	args = append(args, "-l", language)

	if req.Prompt != "" {
		args = append(args, "--prompt", req.Prompt)
	}

	defer os.Remove(tempPath + "-transcript.json")
	cmd := exec.CommandContext(ctx, e.whisperPath, args...)

	// Set LD_LIBRARY_PATH so whisper can find its shared libraries
	whisperDir := filepath.Dir(e.whisperPath)
	ldPath := os.Getenv("LD_LIBRARY_PATH")
	if ldPath != "" {
		ldPath = whisperDir + ":" + ldPath
	} else {
		ldPath = whisperDir
	}
	cmd.Env = append(os.Environ(), "LD_LIBRARY_PATH="+ldPath)
	// The patched pinned CLI can reuse auto-detection's identical first encoder
	// pass. Older runtimes ignore this; explicit languages and decoder policy
	// are unchanged. This is child-local and never a persistent user setting.
	cmd.Env = append(cmd.Env, "OFFGRID_WHISPER_REUSE_LANGUAGE_ENCODER=1")
	// Bound BLAS initialization to the same detected CPU budget as Whisper;
	// do not inherit a machine-wide setting that oversubscribes small laptops.
	cmd.Env = append(cmd.Env, "OPENBLAS_NUM_THREADS="+fmt.Sprint(numCPU))

	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	if err := cmd.Run(); err != nil {
		return nil, fmt.Errorf("whisper failed: %w, stderr: %s", err, stderr.String())
	}

	// Parse JSON output
	var result struct {
		Transcription []struct {
			Timestamps struct {
				From string `json:"from"`
				To   string `json:"to"`
			} `json:"timestamps"`
			Text string `json:"text"`
		} `json:"transcription"`
	}

	// whisper.cpp writes -oj output to a file, not its diagnostic stdout.
	output, err := os.ReadFile(tempPath + "-transcript.json")
	if err != nil {
		return nil, fmt.Errorf("whisper did not produce a transcript: %w", err)
	}
	if err := json.Unmarshal(output, &result); err != nil {
		return nil, fmt.Errorf("invalid whisper transcript: %w", err)
	}

	// Build response
	var fullText strings.Builder
	var segments []Segment
	for i, t := range result.Transcription {
		text := whisperSpeechText(t.Text)
		if strings.TrimSpace(text) == "" {
			continue
		}
		fullText.WriteString(text)
		segments = append(segments, Segment{
			ID:   i,
			Text: text,
		})
	}

	return &TranscriptionResponse{
		Text:     strings.TrimSpace(fullText.String()),
		Segments: segments,
	}, nil
}

// findModelPath finds the full path to a whisper model
func (e *Engine) findModelPath(model string) string {
	if e.runtime.WhisperModelPath != "" {
		return e.runtime.WhisperModelPath
	}
	patterns := []string{
		filepath.Join(e.whisperDir, "ggml-"+model+".bin"),
		filepath.Join(e.whisperDir, model+".bin"),
		filepath.Join(e.whisperDir, model),
	}

	for _, path := range patterns {
		if _, err := os.Stat(path); err == nil {
			return path
		}
	}

	return ""
}

// Speak converts text to speech using Piper
func (e *Engine) Speak(req SpeechRequest) (io.Reader, error) {
	return e.SpeakContext(context.Background(), req)
}

func (e *Engine) Close() {
	if e.nativeTTS != nil {
		e.nativeTTS.close()
	}
	if e.nativeASR != nil {
		e.nativeASR.close()
	}
	if e.worker != nil {
		e.worker.close()
	}
}

func (e *Engine) SpeakContext(ctx context.Context, req SpeechRequest) (io.Reader, error) {
	e.mu.RLock()
	defer e.mu.RUnlock()
	if e.systemVoice {
		return synthesizeSystemVoice(ctx, req)
	}
	if e.worker != nil && e.runtime.TTSModelDir != "" {
		return e.worker.speak(ctx, req, e.runtime.TTSModelDir)
	}

	if !e.IsTTSAvailable() {
		return nil, fmt.Errorf("TTS not available: piper not found or no model installed")
	}

	// Determine output format
	format := req.ResponseFormat
	if format == "" {
		format = "wav"
	}

	// Find model - check Voice first, then Model, then default
	model := req.Voice
	if model == "" {
		model = req.Model
	}
	if model == "" {
		model = e.piperModel
	}
	if model == "" {
		model = "en_US-amy-medium"
	}

	modelPath := e.findPiperModelPath(model)
	if modelPath == "" {
		return nil, fmt.Errorf("piper model not found: %s (requires both .onnx and .onnx.json files). Try running: offgrid setup piper --voice %s", model, model)
	}

	// Build piper command
	args := []string{
		"--model", modelPath,
	}
	if e.runtime.PiperConfigPath != "" {
		args = append(args, "--config", e.runtime.PiperConfigPath)
		if req.Voice != "" && req.Voice != "default" {
			// Managed Piper voices are speaker IDs, not alternate model paths.
			var config struct {
				NumSpeakers int `json:"num_speakers"`
			}
			data, err := os.ReadFile(e.runtime.PiperConfigPath)
			var speaker int
			_, parseErr := fmt.Sscanf(req.Voice, "%d", &speaker)
			if err != nil || json.Unmarshal(data, &config) != nil || parseErr != nil || fmt.Sprint(speaker) != req.Voice || speaker < 0 || speaker >= config.NumSpeakers {
				return nil, fmt.Errorf("selected Piper speaker is unavailable")
			}
			args = append(args, "--speaker", req.Voice)
		}
	}

	if req.Speed != 0 && req.Speed != 1.0 {
		args = append(args, "--length_scale", fmt.Sprintf("%.2f", 1.0/req.Speed))
	}
	if e.nativeTTS != nil {
		return e.nativeTTS.speak(ctx, args, req.Input)
	}
	// Legacy runtimes retain their one-shot CLI contract.
	tempFile, err := os.CreateTemp(e.tempDir, "speech-*."+format)
	if err != nil {
		return nil, fmt.Errorf("failed to create temp file: %w", err)
	}
	tempPath := tempFile.Name()
	tempFile.Close()
	args = append(args, "--output_file", tempPath)

	cmd := exec.CommandContext(ctx, e.piperPath, args...)
	hideSpeechWindow(cmd)
	cmd.Stdin = strings.NewReader(req.Input)

	// Set LD_LIBRARY_PATH for shared libraries (piper needs its bundled libs)
	piperDir := filepath.Dir(e.piperPath)
	cmd.Env = append(os.Environ(), fmt.Sprintf("LD_LIBRARY_PATH=%s:%s", piperDir, os.Getenv("LD_LIBRARY_PATH")))

	var stderr bytes.Buffer
	cmd.Stderr = &stderr

	if err := cmd.Run(); err != nil {
		os.Remove(tempPath)
		return nil, fmt.Errorf("piper failed: %w, stderr: %s", err, stderr.String())
	}

	// Read output file
	audioData, err := os.ReadFile(tempPath)
	if err != nil {
		os.Remove(tempPath)
		return nil, fmt.Errorf("failed to read audio output: %w", err)
	}
	os.Remove(tempPath)

	return bytes.NewReader(audioData), nil
}

// findPiperModelPath finds the full path to a piper model
// Returns empty string if either the .onnx or .onnx.json file is missing
func (e *Engine) findPiperModelPath(model string) string {
	if e.runtime.PiperModelPath != "" {
		return e.runtime.PiperModelPath
	}
	patterns := []string{
		filepath.Join(e.piperDir, model+".onnx"),
		filepath.Join(e.piperDir, "voices", model+".onnx"),
		filepath.Join(e.piperDir, model, model+".onnx"),
	}

	for _, path := range patterns {
		if _, err := os.Stat(path); err == nil {
			// Also verify the JSON config exists (required by Piper)
			jsonPath := path + ".json"
			if _, err := os.Stat(jsonPath); err == nil {
				return path
			}
		}
	}

	return ""
}

// ListVoices returns available TTS voices
func (e *Engine) ListVoices() ([]VoiceInfo, error) {
	var voices []VoiceInfo

	// Scan piper directory for models
	patterns := []string{
		filepath.Join(e.piperDir, "*.onnx"),
		filepath.Join(e.piperDir, "voices", "*.onnx"),
	}

	for _, pattern := range patterns {
		matches, _ := filepath.Glob(pattern)
		for _, match := range matches {
			name := strings.TrimSuffix(filepath.Base(match), ".onnx")
			voice := VoiceInfo{
				Name:  name,
				Model: match,
			}

			// Parse language from name (e.g., en_US-amy-medium)
			parts := strings.Split(name, "-")
			if len(parts) >= 1 {
				voice.Language = strings.Replace(parts[0], "_", "-", 1)
			}
			if len(parts) >= 3 {
				voice.Quality = parts[len(parts)-1]
			}

			voices = append(voices, voice)
		}
	}

	return voices, nil
}

// ListWhisperModels returns available ASR models
func (e *Engine) ListWhisperModels() ([]string, error) {
	var models []string

	pattern := filepath.Join(e.whisperDir, "*.bin")
	matches, _ := filepath.Glob(pattern)

	for _, match := range matches {
		name := filepath.Base(match)
		name = strings.TrimPrefix(name, "ggml-")
		name = strings.TrimSuffix(name, ".bin")
		models = append(models, name)
	}

	return models, nil
}

// Status returns the audio engine status
func (e *Engine) Status() map[string]interface{} {
	whisperModels, _ := e.ListWhisperModels()
	voices, _ := e.ListVoices()

	return map[string]interface{}{
		"asr": map[string]interface{}{
			"available":    e.IsASRAvailable(),
			"whisper_path": e.whisperPath,
			"models":       whisperModels,
			"runtime":      e.HasWhisperBinary() || (e.runtime.ASRModelDir != "" && e.worker != nil),
			"model_dir":    e.runtime.ASRModelDir,
		},
		"tts": map[string]interface{}{
			"available":  e.IsTTSAvailable(),
			"piper_path": e.piperPath,
			"voices":     len(voices),
			"runtime":    e.HasPiperBinary() || (e.runtime.TTSModelDir != "" && e.worker != nil),
			"model_dir":  e.runtime.TTSModelDir,
		},
		"data_dir": e.dataDir,
	}
}
