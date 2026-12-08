package audio

import (
	"context"
	"io"
	"testing"

	"github.com/takuphilchan/offgrid-llm/internal/models"
)

// Renders into a private file. No loudspeaker, microphone, or GUI is used.
func TestInstalledSystemVoiceProducesWAV(t *testing.T) {
	root := t.TempDir()
	engine, err := NewEngine(Config{DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	router := NewPackageRuntime(models.NewPackageStore(root), root, t.TempDir(), engine)
	defer router.Close()
	_, err = router.Speak(context.Background(), SpeechRequest{Model: systemVoiceID + "@1", Voice: "unavailable", Input: "Hello"})
	if err == nil {
		t.Fatal("an unknown voice was accepted")
	}
	recording, err := router.Speak(context.Background(), SpeechRequest{Model: systemVoiceID + "@1", Input: "Packing list updated."})
	if err != nil {
		t.Fatal(err)
	}
	n, err := io.Copy(io.Discard, recording)
	if err != nil || n <= 44 {
		t.Fatalf("expected speech audio, received %d bytes: %v", n, err)
	}
}
