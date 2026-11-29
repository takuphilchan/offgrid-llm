package rag

import (
	"context"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/takuphilchan/offgrid-llm/internal/inference"
)

func TestE5RetrievalInputsPreserveSourceAndIdentifyPipeline(t *testing.T) {
	texts := []string{"Habari za shule", "query: literal source"}
	for _, model := range []string{"multilingual-e5-small-q8_0", "e5-small-v2.gguf"} {
		if got := embeddingInputs(model, texts, false); !reflect.DeepEqual(got, []string{"passage: Habari za shule", "passage: query: literal source"}) {
			t.Fatal(got)
		}
		if got := embeddingInputs(model, texts, true); got[0] != "query: Habari za shule" {
			t.Fatal(got)
		}
		if embeddingPipelineIdentity(model, "digest") == "digest" {
			t.Fatal("unprefixed existing index could be reused")
		}
	}
	if texts[0] != "Habari za shule" || !reflect.DeepEqual(embeddingInputs("bge-small", texts, false), texts) {
		t.Fatal("changed source or other model")
	}
}

func TestE5ChunksPreserveCompleteMultilingualSource(t *testing.T) {
	e := &Engine{embeddingModel: "multilingual-e5-small-f16"}
	chunker := e.embeddingChunker(NewChunker(LargeDocumentChunkingOptions()))
	text := strings.Repeat("المكتبة مفتوحة. Shule inafunguliwa asubuhi. ", 100) + "Final retained sentence."
	chunks := chunker.exactChunks("source", text)
	covered := 0
	for _, chunk := range chunks {
		if len(chunk.Content) > 483 || !utf8.ValidString(chunk.Content) || chunk.Content != text[chunk.StartChar:chunk.EndChar] || chunk.StartChar > covered {
			t.Fatal("invalid or missing source coverage")
		}
		covered = max(covered, chunk.EndChar)
	}
	if covered != len(text) {
		t.Fatal("truncated document", covered, len(text))
	}
}

// This launches the supplied native runtime against a real model. All sources,
// indexes and mutations belong to t.TempDir, never an installed workspace.
func TestE5RealMultilingualKnowledge(t *testing.T) {
	model := os.Getenv("OFFGRID_TEST_E5_MODEL")
	if model == "" {
		t.Skip("set OFFGRID_TEST_E5_MODEL and OFFGRID_LLAMA_SERVER_PATH")
	}
	if os.Getenv("OFFGRID_LLAMA_SERVER_PATH") == "" {
		t.Fatal("explicit offline runtime required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	dir := t.TempDir()
	modelID := strings.TrimSuffix(filepath.Base(model), ".gguf")
	worker := inference.NewEmbeddingEngine(t.TempDir())
	defer worker.Unload()
	e := NewEngine(worker, dir)
	defer e.Close()
	e.SetModelResolver(func(string) (string, error) { return model, nil })
	started := time.Now()
	if err := e.AutoEnableWithModel(ctx, []string{"Qwen3.5-2B-Q4_K_M", modelID}); err != nil {
		t.Fatal(err)
	}
	t.Logf("embedding startup %s", time.Since(started))
	if worker.GetDimensions() != 384 {
		t.Fatal("unexpected model dimension", worker.GetDimensions())
	}
	queries := []struct{ name, text, query string }{
		{"library", "The village library lends books for two weeks. Readers return them at the front desk.", "Combien de temps peut-on emprunter des livres à la bibliothèque ?"},
		{"water", "The solar water pump is inspected every Friday. Clean the inlet filter before restarting the pump.", "متى يتم فحص مضخة المياه التي تعمل بالطاقة الشمسية؟"},
		{"school", "The primary school opens at eight in the morning. Children bring their notebooks to class.", "Shule ya msingi inafunguliwa saa ngapi asubuhi?"},
		{"market", "The farmers market sells fresh tomatoes and maize on Saturday beside the railway station.", "Onde fica o mercado dos agricultores que vende milho?"},
		{"clinic", "The village clinic stores vaccines in a temperature monitored refrigerator.", "How are vaccines stored at the clinic?"},
	}
	ids := map[string]string{}
	for _, item := range queries {
		doc, err := e.IngestText(ctx, item.name, item.text, nil)
		if err != nil {
			t.Fatal(err)
		}
		ids[item.name] = doc.ID
	}
	e.hybridAlpha = 1 // These queries must pass semantic retrieval without keyword assistance.
	for _, item := range queries {
		start := time.Now()
		opts := DefaultSearchOptions()
		opts.MinScore = 0
		opts.TopK = 1
		result, err := e.Search(ctx, item.query, opts)
		if err != nil {
			t.Fatal(err)
		}
		if len(result.Results) != 1 || result.Results[0].DocumentID != ids[item.name] {
			t.Fatalf("%s retrieval: %+v", item.name, result)
		}
		t.Logf("%s retrieval %s score %.4f", item.name, time.Since(start), result.Results[0].Score)
	}
	store := e.store.(indexMetadataStore)
	longText := strings.Repeat("الطاقة الشمسية توفر الكهرباء للقرية. ", 75) + "The final retained sentence describes a purple mountain."
	doc, err := e.IngestText(ctx, "long-multilingual", longText, nil)
	if err != nil {
		t.Fatal("long multilingual ingest", err)
	}
	if doc.ChunkCount < 2 || doc.RawContent != longText {
		t.Fatal("long source was truncated")
	}
	meta, _, err := store.GetIndexMetadata()
	if err != nil {
		t.Fatal(err)
	}
	meta.EmbeddingIdentity = strings.TrimSuffix(meta.EmbeddingIdentity, e5IndexSuffix)
	if err = store.SetIndexMetadata(meta); err != nil {
		t.Fatal(err)
	}
	if err = e.Enable(ctx, modelID); err == nil {
		t.Fatal("accepted an index without required task prefixes")
	}
	docs, err := e.store.ListDocuments()
	if err != nil || len(docs) != len(queries)+1 {
		t.Fatal("mismatch damaged retained sources", err)
	}
}
