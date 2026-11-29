package server

import (
	"context"
	"errors"
	"fmt"
	"log"
	"github.com/takuphilchan/offgrid-llm/internal/resource"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
	"time"
)

type contextCapacityError struct{ requested, available int }

func (e *contextCapacityError) Error() string {
	return fmt.Sprintf("insufficient memory for the requested %d-token allocation (estimated available capacity: %d); free memory and retry, or explicitly select a smaller context/model; configuration was not changed", e.requested, e.available)
}

func (s *Server) checkModelLoadCapacity(ctx context.Context, modelID string, requested int) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	metadata, err := s.localChatMetadata(modelID)
	if err != nil {
		return err
	}
	parked := false
	return waitForLoadCapacity(ctx, 3*time.Second, 100*time.Millisecond, func() error {
		detect := resource.DetectMemoryResources
		if s.config.EnableGPU {
			detect = resource.DetectResources
		}
		resources, err := detect()
		if err != nil {
			return fmt.Errorf("cannot measure memory before model loading: %w", err)
		}
		err = checkContextCapacity(metadata, resources, requested, s.config.KVCacheType, s.config.InferenceSlots, s.config.EnableGPU, s.config.EnableGPU && s.config.NumGPULayers == 0)
		if err != nil && !parked && s.embeddingEngine != nil {
			var parkErr error
			parked, parkErr = s.embeddingEngine.ParkIdle()
			if parkErr != nil {
				return fmt.Errorf("release idle embedding worker before model load: %w", parkErr)
			}
			if parked {
				log.Printf("Released idle embedding worker before loading %s; rechecking memory", modelID)
			}
		}
		if err != nil && metadata != nil {
			return fmt.Errorf("%w (free host memory %d MiB, model file %d MiB)", err, resources.AvailableHostMemoryMB(), (metadata.Size+(1<<20)-1)>>20)
		}
		return err
	})
}

// The previous process has exited, but GPU drivers can report its allocation
// briefly afterward. Re-measure before rejecting the next load. This retries
// only observation: no model load, generation or external action is replayed.
func waitForLoadCapacity(ctx context.Context, budget, interval time.Duration, check func() error) error {
	deadline := time.NewTimer(budget)
	defer deadline.Stop()
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		err := check()
		var capacity *contextCapacityError
		if !errors.As(err, &capacity) {
			return err
		}
		timer := time.NewTimer(interval)
		select {
		case <-ctx.Done():
			timer.Stop()
			return ctx.Err()
		case <-deadline.C:
			timer.Stop()
			return err
		case <-timer.C:
		}
	}
}

func checkContextCapacity(model *api.ModelMetadata, resources *resource.SystemResources, requested int, cache string, slots int, gpu bool, automaticGPU ...bool) error {
	capacity := estimateContextCapacity(model, resources, cache, slots, gpu, automaticGPU...)
	if requested > capacity {
		return &contextCapacityError{requested, capacity}
	}
	return nil
}
