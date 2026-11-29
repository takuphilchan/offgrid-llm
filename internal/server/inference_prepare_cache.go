package server

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"sync"

	"github.com/takuphilchan/offgrid-llm/internal/inference"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

type promptPreparationKey struct {
	model      string
	generation uint64
	context    int
	prefix     [32]byte
}

// A bounded receipt of startup prefill for the current process generation, not
// an answer cache or an assertion that later requests cannot replace KV state.
type promptPreparationCache struct {
	mu      sync.Mutex
	pending chan struct{}
	key     promptPreparationKey
	tokens  int
}

func (s *Server) prepareConversationPrefix(ctx context.Context, lease *inference.LegacyGenerationLease, preparer inference.PromptPrefixPreparer, request *api.ChatCompletionRequest) (int, error) {
	encoded, err := json.Marshal(request)
	if err != nil {
		return 0, err
	}
	s.modelMutex.Lock()
	key := promptPreparationKey{request.Model, s.currentGeneration, s.currentContext, sha256.Sum256(encoded)}
	s.modelMutex.Unlock()
	cache := &s.prefixPreparation
	for {
		if err := ctx.Err(); err != nil {
			return 0, err
		}
		cache.mu.Lock()
		if key.generation != 0 && cache.key == key && cache.tokens > 0 {
			tokens := cache.tokens
			cache.mu.Unlock()
			return tokens, nil
		}
		if cache.pending != nil {
			done := cache.pending
			cache.mu.Unlock()
			select {
			case <-done:
				continue
			case <-ctx.Done():
				return 0, ctx.Err()
			}
		}
		cache.pending = make(chan struct{})
		cache.mu.Unlock()
		var tokens int
		err = lease.Run(ctx, func(admitted context.Context) error {
			var prepareErr error
			tokens, prepareErr = preparer.PreparePromptPrefix(admitted, request)
			return prepareErr
		})
		cache.mu.Lock()
		if err == nil && key.generation != 0 && tokens > 0 {
			cache.key, cache.tokens = key, tokens
		}
		close(cache.pending)
		cache.pending = nil
		cache.mu.Unlock()
		return tokens, err
	}
}
