package server

import (
	"bytes"
	"log"
	"strings"
	"testing"

	"github.com/takuphilchan/offgrid-llm/internal/config"
	"github.com/takuphilchan/offgrid-llm/internal/inference"
)

func TestStartupPrewarmRespectsDedicatedSetting(t *testing.T) {
	// A cache without a warmer reports any attempted prewarm synchronously.
	// No model files, background I/O or native inference are needed here.
	cache := inference.NewModelCache(1, 0, t.TempDir())
	defer cache.StopMonitor()
	previous := log.Writer()
	t.Cleanup(func() { log.SetOutput(previous) })
	for _, prewarm := range []bool{false, true} {
		for _, fastSwitch := range []bool{false, true} {
			var output bytes.Buffer
			log.SetOutput(&output)
			s := &Server{config: &config.Config{PrewarmModels: prewarm, FastSwitchMode: fastSwitch}, modelCache: cache}
			if err := s.startLlamaServer(); err != nil {
				t.Fatal(err)
			}
			attempted := strings.Contains(output.String(), "mmap warmer not initialized")
			if attempted != prewarm {
				t.Fatalf("prewarm=%t fastSwitch=%t: attempted=%t; %s", prewarm, fastSwitch, attempted, output.String())
			}
		}
	}
}
