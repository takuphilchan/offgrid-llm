package audio

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"
)

// ':' is outside the package ID alphabet so installed packages cannot shadow
// a platform capability. Only this absolute OS-provided executable is used.
const systemVoiceID = "system:macos-voice"
const systemVoiceExecutable = "/usr/bin/say"

func systemVoiceAvailable() bool {
	if runtime.GOOS != "darwin" {
		return false
	}
	info, err := os.Stat(systemVoiceExecutable)
	return err == nil && info.Mode().IsRegular() && info.Mode().Perm()&0111 != 0
}

func synthesizeSystemVoice(ctx context.Context, req SpeechRequest) (io.Reader, error) {
	if !systemVoiceAvailable() || req.Voice != "" {
		return nil, errors.New("the installed macOS default voice is required")
	}
	speed := req.Speed
	if speed == 0 {
		speed = 1
	}
	if math.IsNaN(speed) || speed < 0.25 || speed > 4 {
		return nil, errors.New("speech speed must be between 0.25 and 4")
	}
	dir, err := os.MkdirTemp("", "offgrid-system-speech-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)
	path := filepath.Join(dir, "voice.wav")
	ctx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, systemVoiceExecutable, "-r", strconv.Itoa(int(175*speed)), "--file-format=WAVE", "--data-format=LEI16@22050", "-o", path)
	// Use stdin so even a sentence starting with '-' is plain speech.
	// Neutralize Apple's embedded [[speech commands]] in untrusted prose.
	cmd.Stdin = strings.NewReader(strings.ReplaceAll(req.Input, "[", "("))
	if err := cmd.Run(); err != nil {
		return nil, fmt.Errorf("macOS speech synthesis failed: %w", err)
	}
	info, err := os.Stat(path)
	if err != nil || info.Size() <= 44 || info.Size() > 32<<20 {
		return nil, errors.New("macOS speech returned an empty or oversized file")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	if len(data) <= 44 || string(data[:4]) != "RIFF" || string(data[8:12]) != "WAVE" || uint64(binary.LittleEndian.Uint32(data[4:8]))+8 != uint64(len(data)) {
		return nil, errors.New("macOS speech returned an incomplete WAV")
	}
	return bytes.NewReader(data), nil
}
