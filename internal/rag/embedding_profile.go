package rag

import (
	"context"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/takuphilchan/offgrid-llm/internal/inference"
)

var e5ModelName = regexp.MustCompile(`(?i)(^|[-_/])e5([-_.]|$)`)

const e5IndexSuffix = ":e5-query-passage-v1"

func embeddingPipelineIdentity(model, runtimeIdentity string) string {
	if runtimeIdentity != "" && e5ModelName.MatchString(filepath.Base(model)) {
		return runtimeIdentity + e5IndexSuffix
	}
	return runtimeIdentity
}

func embeddingOptions(model string) inference.EmbeddingOptions {
	opts := inference.DefaultEmbeddingOptions()
	if e5ModelName.MatchString(filepath.Base(model)) {
		opts.PoolingMethod = "mean"
	}
	return opts
}

// E5 retrieval uses these English task prefixes for every input language. They
// belong only to model input; evidence text and source offsets stay unchanged.
func embeddingInputs(model string, texts []string, query bool) []string {
	if !e5ModelName.MatchString(filepath.Base(model)) {
		return texts
	}
	prefix := "passage: "
	if query {
		prefix = "query: "
	}
	prepared := make([]string, len(texts))
	for i, text := range texts {
		prepared[i] = prefix + text
	}
	return prepared
}

func (e *Engine) generateQueryEmbeddings(ctx context.Context, texts []string) ([][]float32, error) {
	return e.generatePreparedEmbeddings(ctx, embeddingInputs(e.embeddingModel, texts, true))
}

func (e *Engine) runtimeEmbeddingIdentity() string {
	if e5ModelName.MatchString(filepath.Base(e.embeddingModel)) {
		return strings.TrimSuffix(e.embeddingIdentity, e5IndexSuffix)
	}
	return e.embeddingIdentity
}

func (e *Engine) embeddingChunker(chunker *Chunker) *Chunker {
	if !e5ModelName.MatchString(filepath.Base(e.embeddingModel)) {
		return chunker
	}
	// A conservative UTF-8 byte bound leaves room for task prefixes and special
	// tokens within E5's 512-token encoder. No document suffix is truncated.
	copy := *chunker
	copy.maximumBytes = 480
	copy.options.ChunkSize = min(copy.options.ChunkSize, 480)
	copy.options.ChunkOverlap = min(copy.options.ChunkOverlap, copy.options.ChunkSize/3)
	return &copy
}
