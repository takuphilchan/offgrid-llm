package audio

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/takuphilchan/offgrid-llm/internal/models"
)

func TestWhisperThreadBudget(t *testing.T) {
	for available, want := range map[int]int{1: 1, 2: 2, 4: 4, 8: 4, 12: 6, 16: 8, 32: 8} {
		if got := whisperThreads(available); got != want {
			t.Errorf("whisperThreads(%d) = %d, want %d", available, got, want)
		}
	}
}

func TestPinnedSpeechSelectionReadsOnlyItsRevision(t *testing.T) {
	store, root, ids := fixturePackages(t)
	legacy, err := NewEngine(Config{DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	legacy.whisperPath = "fixture-whisper"
	router := NewPackageRuntime(store, root, t.TempDir(), legacy)
	defer router.Close()
	states, err := store.List()
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range states {
		if s.ID != ids["whisper"] {
			continue
		}
		if err := os.WriteFile(filepath.Join(root, models.PackageDirectory, "unrelated"), []byte("invalid entry"), 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := store.List(); err == nil {
			t.Fatal("expected full inventory scan to encounter the unrelated entry")
		}
		id := s.ID + "@" + s.Revision
		profile, err := router.selectProfile(context.Background(), id, models.CapabilityTranscription)
		if err != nil || profile == nil || profile.ID != s.ID || profile.Revision != s.Revision {
			t.Fatalf("pinned selection: %v, %v", profile, err)
		}
		if _, err := router.selectProfile(context.Background(), id, models.CapabilitySynthesis); err == nil {
			t.Fatal("a transcription package was accepted for synthesis")
		}
		return
	}
	t.Fatal("fixture missing Whisper")
}

func TestNativeSpeechAlternationRetainsVerifiedPairAndReleasesOnClose(t *testing.T) {
	store, root, ids := fixturePackages(t)
	legacy, err := NewEngine(Config{DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	legacy.whisperPath, legacy.piperPath = "fixture-whisper", "fixture-piper"
	router := NewPackageRuntime(store, root, t.TempDir(), legacy)
	defer router.Close()
	if err := router.PrepareTranscription(context.Background(), ids["whisper"]); err != nil {
		t.Fatal(err)
	}
	initial, err := router.Profiles(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	for _, profile := range initial {
		if profile.SmokeTested {
			t.Fatal("preparation alone recorded successful inference")
		}
	}
	var asr *Engine
	for _, kind := range []string{"whisper", "piper", "whisper", "piper"} {
		capability := models.CapabilitySynthesis
		if kind == "whisper" {
			capability = models.CapabilityTranscription
		}
		err = router.withEngine(context.Background(), ids[kind], capability, false, func(_ context.Context, e *Engine, managed bool) error {
			if !managed {
				t.Fatal("lost managed routing")
			}
			if kind == "whisper" {
				if asr != nil && asr != e {
					t.Fatal("ASR lease/engine reacquired on conversation switch")
				}
				asr = e
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	profiles, _ := router.Profiles(context.Background())
	for _, p := range profiles {
		if p.Architecture == "whisper" || p.Architecture == "piper" {
			if err := store.Remove(p.ID, p.Revision); err != models.ErrPackageInUse {
				t.Fatal("pair not leased", err)
			}
		}
	}
	router.Close()
	for _, p := range profiles {
		if p.Architecture == "whisper" || p.Architecture == "piper" {
			if err := store.Remove(p.ID, p.Revision); err != nil {
				t.Fatal("close leaked package", err)
			}
		}
	}
}
