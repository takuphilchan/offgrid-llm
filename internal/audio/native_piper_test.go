package audio

import (
	"context"
	"encoding/binary"
	"io"
	"os"
	"strings"
	"testing"
	"time"
)

func TestNativePiperRealReuseAndCancellation(t *testing.T) {
	program, model, config := os.Getenv("OFFGRID_TEST_PIPER"), os.Getenv("OFFGRID_TEST_PIPER_MODEL"), os.Getenv("OFFGRID_TEST_PIPER_CONFIG")
	if program == "" || model == "" || config == "" {
		t.Skip("set explicit pinned Piper/runtime/voice paths")
	}
	w := &nativePiper{path: program, gate: make(chan struct{}, 1)}
	defer w.close()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	args := []string{"--model", model, "--config", config}
	pid := 0
	for i := 0; i < 3; i++ {
		start := time.Now()
		reader, err := w.speak(ctx, args, "Welcome to OffGrid. We can continue our conversation offline.")
		if err != nil {
			t.Fatal(err)
		}
		audio, err := io.ReadAll(reader)
		if err != nil {
			t.Fatal(err)
		}
		if len(audio) < 16000 || string(audio[:4]) != "RIFF" || int(binary.LittleEndian.Uint32(audio[4:8]))+8 != len(audio) {
			t.Fatal("invalid synthesized audio")
		}
		if i == 0 {
			pid = w.proc.cmd.Process.Pid
		} else if pid != w.proc.cmd.Process.Pid {
			t.Fatal("reloaded TTS model")
		}
		t.Logf("turn %d TTS %s pid=%d wav_bytes=%d", i+1, time.Since(start), pid, len(audio))
	}
	old := w.proc.cmd
	dir := w.proc.dir
	short, stop := context.WithTimeout(ctx, 20*time.Millisecond)
	defer stop()
	_, err := w.speak(short, args, strings.Repeat("This request must be interrupted. ", 40))
	if err == nil || w.proc != nil || old.ProcessState == nil {
		t.Fatal("cancel did not reap the owned worker", err)
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatal("cancel retained temporary speech", err)
	}
	if _, err = w.speak(ctx, args, "The next response recovers normally."); err != nil {
		t.Fatal(err)
	}
	w.close()
	if w.proc != nil {
		t.Fatal("shutdown retained voice process")
	}
}
