package audio

import (
	"bytes"
	"context"
	"encoding/binary"
	"os"
	"strings"
	"testing"
	"time"
)

func TestWhisperPipeRejectsOversizedAndTruncatedResponse(t *testing.T) {
	for _, header := range [][3]uint32{{0, 0, 0}, {whisperPipeMagic, 33, 1}, {whisperPipeMagic, 2, 8193}, {whisperPipeMagic, 2, 1}} {
		var frame bytes.Buffer
		_ = binary.Write(&frame, binary.LittleEndian, header)
		if _, err := readWhisperResponse(&frame); err == nil {
			t.Fatal("accepted corrupt speech frame", header)
		}
	}
}

func TestNativeWhisperRealReuseAndCancellation(t *testing.T) {
	cli, model, clip := os.Getenv("OFFGRID_TEST_WHISPER_CLI"), os.Getenv("OFFGRID_TEST_WHISPER_MODEL"), os.Getenv("OFFGRID_TEST_WHISPER_WAV")
	if cli == "" || model == "" || clip == "" {
		t.Skip("set explicit native Whisper CLI/model/WAV paths")
	}
	audio, err := os.ReadFile(clip)
	if err != nil {
		t.Fatal(err)
	}
	if !nativeWhisperWAV(audio) {
		t.Fatal("qualification clip must be browser-format PCM16 WAV")
	}
	e, err := NewEngine(Config{DataDir: t.TempDir(), WhisperPath: cli, Runtime: RuntimeConfig{WhisperModelPath: model}})
	if err != nil {
		t.Fatal(err)
	}
	defer e.Close()
	if e.nativeASR == nil {
		t.Fatal("worker missing")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	pid := 0
	var baseline string
	for i := 0; i < 3; i++ {
		start := time.Now()
		response, err := e.TranscribeContext(ctx, TranscriptionRequest{File: bytes.NewReader(audio), Filename: "capture.wav", Language: "auto"})
		if err != nil {
			t.Fatal(err)
		}
		if len(strings.Fields(response.Text)) < 4 {
			t.Fatal("missing usable transcript", response.Text)
		}
		if i == 0 {
			baseline = response.Text
			pid = e.nativeASR.proc.cmd.Process.Pid
		} else if response.Text != baseline || e.nativeASR.proc.cmd.Process.Pid != pid {
			t.Fatalf("reloaded model or changed repeated transcript: pid %d -> %d, text %q -> %q", pid, e.nativeASR.proc.cmd.Process.Pid, baseline, response.Text)
		}
		t.Logf("turn %d ASR %s pid=%d language=%s text=%q", i+1, time.Since(start), pid, response.Language, response.Text)
	}
	legacy, err := NewEngine(Config{DataDir: t.TempDir(), WhisperPath: cli, Runtime: RuntimeConfig{WhisperModelPath: model}})
	if err != nil {
		t.Fatal(err)
	}
	defer legacy.Close()
	legacy.nativeASR = nil
	result, err := legacy.TranscribeContext(ctx, TranscriptionRequest{File: bytes.NewReader(audio), Filename: "capture.wav", Language: "auto"})
	if err != nil {
		t.Fatal(err)
	}
	if result.Text != baseline {
		t.Fatalf("native decoder differs from pinned CLI: %q vs %q", baseline, result.Text)
	}
	old := e.nativeASR.proc.cmd
	short, stop := context.WithTimeout(ctx, 30*time.Millisecond)
	defer stop()
	_, err = e.TranscribeContext(short, TranscriptionRequest{File: bytes.NewReader(audio), Filename: "capture.wav", Language: "auto"})
	if err == nil || e.nativeASR.proc != nil || old.ProcessState == nil {
		t.Fatal("cancel did not reap the owned process", err)
	}
	result, err = e.TranscribeContext(ctx, TranscriptionRequest{File: bytes.NewReader(audio), Filename: "capture.wav", Language: "auto"})
	if err != nil || result.Text != baseline {
		t.Fatal("speech did not recover after cancellation", err)
	}
	e.Close()
	if e.nativeASR.proc != nil {
		t.Fatal("shutdown retained model process")
	}
}
