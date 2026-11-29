package models

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

// Registry manages available models
type Registry struct {
	onnxCount    atomic.Int64
	mu           sync.RWMutex
	importMu     sync.Mutex
	models       map[string]*api.ModelMetadata
	modelsDir    string
	loadedModels map[string]interface{} // actual loaded model instances
	packages     *PackageStore
}

// NewRegistry creates a new model registry
func NewRegistry(modelsDir string) *Registry {
	return &Registry{
		models:       make(map[string]*api.ModelMetadata),
		modelsDir:    modelsDir,
		loadedModels: make(map[string]interface{}),
		packages:     NewPackageStore(modelsDir),
	}
}

// Packages shares the registry's managed root but is excluded from its legacy
// single-file inference projection.
func (r *Registry) Packages() *PackageStore { return r.packages }

// ScanModels scans the models directory for available models
func (r *Registry) ScanModels() error {
	return r.scanModels(true)
}

// ScanModelsReadOnly inspects an existing model directory without creating it.
// CLI diagnostics must not initialize user storage as a side effect of a read.
func (r *Registry) ScanModelsReadOnly() error {
	return r.scanModels(false)
}

func (r *Registry) scanModels(createDirectory bool) error {
	r.mu.Lock()
	defer r.mu.Unlock()

	previouslyLoaded := make(map[string]bool, len(r.models))
	for id, metadata := range r.models {
		previouslyLoaded[id] = metadata != nil && metadata.IsLoaded
	}
	// Clear existing models to get fresh state
	r.models = make(map[string]*api.ModelMetadata)

	if createDirectory {
		if err := os.MkdirAll(r.modelsDir, 0755); err != nil {
			return fmt.Errorf("failed to create models directory: %w", err)
		}
	} else if info, err := os.Stat(r.modelsDir); err != nil {
		return err
	} else if !info.IsDir() {
		return fmt.Errorf("models path is not a directory: %s", r.modelsDir)
	}

	// Scan for .gguf files
	err := filepath.Walk(r.modelsDir, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}

		if info.IsDir() {
			if info.Name() == PackageDirectory || info.Name() == modelAssetsDirectory {
				return filepath.SkipDir
			}
			return nil
		}

		// Skip temporary download files
		if strings.HasSuffix(path, ".tmp") {
			return nil
		}

		// Check for supported model formats
		if isProjectorFilename(filepath.Base(path)) || auxiliaryGGUF(filepath.Base(path)) {
			return nil
		}
		ext := filepath.Ext(path)
		if ext == ".gguf" || ext == ".ggml" || ext == ".bin" {
			modelID := r.generateModelID(path)
			modelType := r.detectModelType(modelID, path)
			metadata := &api.ModelMetadata{
				ID:           modelID,
				Name:         filepath.Base(path),
				Path:         path,
				Size:         info.Size(),
				Format:       ext[1:], // Remove the dot
				Quantization: r.detectQuantization(path),
				ContextSize:  0, // Unknown until bounded GGUF metadata is read.
				Parameters:   r.detectParameters(path),
				Type:         modelType,
				IsLoaded:     previouslyLoaded[modelID],
			}
			if ext == ".gguf" {
				if profile, profileErr := ReadGGUFContextProfile(path); profileErr == nil {
					metadata.Architecture = profile.Architecture
					metadata.ArtifactName = profile.ArtifactName
					metadata.ArtifactOrganization = profile.ArtifactOrganization
					metadata.ArtifactLicense = profile.ArtifactLicense
					metadata.ContextSize = profile.ContextLength
					metadata.KVElementsPerToken = profile.KVElementsPerToken
				}
			}

			// Check for projector
			projectorFilename := GetProjectorFilename(modelID, filepath.Base(path))
			if projectorPath, bundle, ok := installedCompanionBundle(path); ok {
				metadata.ProjectorPath = projectorPath
				metadata.SourceRepository = bundle.Repository
				metadata.SourceRevision = bundle.Revision
			} else if _, receiptErr := os.Lstat(path + ".assets.json"); os.IsNotExist(receiptErr) && projectorFilename != "" {
				projectorPath := filepath.Join(filepath.Dir(path), projectorFilename)
				if info, err := os.Lstat(projectorPath); err == nil && info.Mode().IsRegular() {
					metadata.ProjectorPath = projectorPath
				}
			}

			r.models[modelID] = metadata
		}

		return nil
	})
	if err == nil {
		r.RefreshPackageCount()
	}
	return err
}

// AvailableModelCount reports the most recently inventoried catalog. Operational
// health probes must not open every package manifest on a busy USB drive.
func (r *Registry) AvailableModelCount() int {
	r.mu.RLock()
	defer r.mu.RUnlock()
	count := int(r.onnxCount.Load())
	for id := range r.models {
		if !strings.HasPrefix(id, ONNXEmbeddingPrefix) {
			count++
		}
	}
	return count
}

// ListModels returns all available models
func (r *Registry) ListModels() []api.Model {
	r.mu.RLock()
	defer r.mu.RUnlock()

	models := make([]api.Model, 0, len(r.models))
	for _, meta := range r.models {
		if strings.HasPrefix(meta.ID, ONNXEmbeddingPrefix) {
			continue
		}
		// Format size in GB
		sizeGB := fmt.Sprintf("%.2f GB", float64(meta.Size)/(1024*1024*1024))
		if meta.Size < 1024*1024*1024 {
			sizeGB = fmt.Sprintf("%.0f MB", float64(meta.Size)/(1024*1024))
		}

		format := ""
		if meta.Format == FormatGGUF {
			format = FormatGGUF
		}
		models = append(models, api.Model{
			ID:                   meta.ID,
			Object:               "model",
			Created:              time.Now().Unix(),
			OwnedBy:              "offgrid-llm",
			Architecture:         meta.Architecture,
			ArtifactName:         meta.ArtifactName,
			ArtifactOrganization: meta.ArtifactOrganization,
			ArtifactLicense:      meta.ArtifactLicense,
			SourceRepository:     meta.SourceRepository,
			SourceRevision:       meta.SourceRevision,
			Loaded:               meta.IsLoaded,
			Type:                 meta.Type,
			Size:                 meta.Size,
			SizeGB:               sizeGB,
			Engine:               EngineLlamaCPP,
			Format:               format,
		})
	}

	return append(models, r.listONNXEmbeddingModels()...)
}

// SyncLoadedModels updates the catalog from a process ownership snapshot.
// A status poll must not enumerate package files or reset the load timestamp.
func (r *Registry) SyncLoadedModels(ids []string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for id, meta := range r.models {
		loaded := slices.Contains(ids, id)
		if meta == nil || meta.IsLoaded == loaded {
			continue
		}
		meta.IsLoaded = loaded
		if loaded {
			meta.LoadedAt = time.Now()
		} else {
			meta.LoadedAt = time.Time{}
		}
	}
}

// CountLoadedModels returns how many models are currently marked as loaded.
func (r *Registry) CountLoadedModels() int {
	r.mu.RLock()
	defer r.mu.RUnlock()
	count := 0
	for _, meta := range r.models {
		if meta != nil && meta.IsLoaded {
			count++
		}
	}
	return count
}

// DeleteModel removes a model from the registry and deletes the file
func (r *Registry) DeleteModel(modelID string) error {
	if strings.HasPrefix(modelID, ONNXEmbeddingPrefix) {
		return fmt.Errorf("embedding packages must be removed through package management")
	}
	r.mu.Lock()
	defer r.mu.Unlock()

	// Find the model
	meta, exists := r.models[modelID]
	if !exists {
		return fmt.Errorf("model %s not found in registry (available: %v)", modelID, r.getModelIDs())
	}

	// Delete the file
	fmt.Printf("Attempting to delete file: %s\n", meta.Path)
	if err := os.Remove(meta.Path); err != nil {
		if os.IsNotExist(err) {
			fmt.Printf("File already deleted: %s\n", meta.Path)
		} else {
			return fmt.Errorf("failed to delete model file %s: %w", meta.Path, err)
		}
	} else {
		fmt.Printf("Successfully deleted file: %s\n", meta.Path)
	}

	// Remove from registry
	delete(r.models, modelID)
	delete(r.loadedModels, modelID)

	return nil
}

func (r *Registry) getModelIDs() []string {
	ids := make([]string, 0, len(r.models))
	for id := range r.models {
		ids = append(ids, id)
	}
	return ids
}

// GetModel retrieves a model by ID
func (r *Registry) GetModel(id string) (*api.ModelMetadata, error) {
	if strings.HasPrefix(id, ONNXEmbeddingPrefix) {
		return r.getONNXEmbeddingMetadata(id)
	}
	r.mu.RLock()
	defer r.mu.RUnlock()

	model, exists := r.models[id]
	if !exists {
		return nil, fmt.Errorf("model not found: %s", id)
	}

	copy := *model
	return &copy, nil
}

// GetChatModel is the language-generation admission boundary. Speech packages
// are not in this projection and unknown explicit types are never chat models.
func (r *Registry) GetChatModel(id string) (*api.ModelMetadata, error) {
	m, err := r.GetModel(id)
	if err != nil {
		return nil, err
	}
	if !api.IsChatModelType(m.Type) || IsManagedPackagePath(m.Path) {
		return nil, fmt.Errorf("model %q does not support chat", id)
	}
	return m, nil
}

// IsManagedPackagePath prevents explicit paths and legacy aliases from bypassing
// package routing. Symlinks to managed artifacts are resolved when possible.
func IsManagedPackagePath(filename string) bool {
	if resolved, err := filepath.EvalSymlinks(filename); err == nil {
		filename = resolved
	}
	for _, part := range strings.Split(strings.ReplaceAll(filepath.Clean(filename), `\`, "/"), "/") {
		if strings.EqualFold(part, PackageDirectory) {
			return true
		}
	}
	return false
}

// LoadModel records that the runtime successfully loaded a model. Runtime
// ownership belongs to inference.ModelCache; the registry is only a catalog.
func (r *Registry) LoadModel(id string) error {
	return r.SetLoaded(id, true)
}

// SetLoaded synchronizes catalog metadata with the inference runtime.
func (r *Registry) SetLoaded(id string, loaded bool) error {
	r.mu.Lock()
	defer r.mu.Unlock()

	model, exists := r.models[id]
	if !exists {
		return fmt.Errorf("model not found: %s", id)
	}

	model.IsLoaded = loaded
	if loaded {
		model.LoadedAt = time.Now()
	} else {
		model.LoadedAt = time.Time{}
	}

	return nil
}

// UnloadModel unloads a model from memory
func (r *Registry) UnloadModel(id string) error {
	return r.SetLoaded(id, false)
}

// ImportFromUSB imports a model from a USB drive or external storage
func (r *Registry) ImportFromUSB(sourcePath, modelName string) error {
	info, err := os.Lstat(sourcePath)
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return fmt.Errorf("model source must be a regular file")
	}
	source, err := os.Open(sourcePath)
	if err != nil {
		return err
	}
	defer source.Close()
	opened, err := source.Stat()
	if err != nil {
		return err
	}
	if !os.SameFile(info, opened) {
		return fmt.Errorf("model source changed during import")
	}
	_, err = r.ImportGGUF(context.Background(), modelName, info.Size(), source)
	return err
}

// SaveRegistry saves the registry to disk
func (r *Registry) SaveRegistry(path string) error {
	r.mu.RLock()
	defer r.mu.RUnlock()

	data, err := json.MarshalIndent(r.models, "", "  ")
	if err != nil {
		return err
	}

	return os.WriteFile(path, data, 0644)
}

// LoadRegistry loads the registry from disk
func (r *Registry) LoadRegistry(path string) error {
	r.mu.Lock()
	defer r.mu.Unlock()

	data, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			return nil // No registry file yet, that's OK
		}
		return err
	}

	return json.Unmarshal(data, &r.models)
}

// Helper functions

func (r *Registry) generateModelID(path string) string {
	// Simple ID generation from filename
	base := filepath.Base(path)
	return base[:len(base)-len(filepath.Ext(base))]
}

func (r *Registry) detectQuantization(path string) string {
	name := filepath.Base(path)

	// Common quantization patterns (uppercase, specific first)
	quantizations := []string{
		"Q2_K", "Q3_K_S", "Q3_K_M", "Q3_K_L",
		"Q4_0", "Q4_1", "Q4_K_S", "Q4_K_M",
		"Q5_0", "Q5_1", "Q5_K_S", "Q5_K_M",
		"Q6_K", "Q8_0", "F16", "F32",
		"IQ1_S", "IQ1_M", "IQ2_XXS", "IQ2_XS", "IQ2_S", "IQ2_M",
		"IQ3_XXS", "IQ3_XS", "IQ3_S", "IQ3_M",
		"IQ4_XS", "IQ4_NL",
	}

	for _, quant := range quantizations {
		if contains(name, quant) {
			return quant
		}
	}

	// Handle simplified quant names (e.g., Microsoft's "q4" naming)
	lower := strings.ToLower(name)
	base := strings.TrimSuffix(lower, ".gguf")

	// Check for simplified patterns
	type simplifiedPattern struct {
		suffix string
		quant  string
	}
	simplifiedPatterns := []simplifiedPattern{
		// Check longer patterns first (more specific)
		{"-q4_0", "Q4_0"}, {"_q4_0", "Q4_0"}, {".q4_0", "Q4_0"},
		{"-q4_1", "Q4_1"}, {"_q4_1", "Q4_1"}, {".q4_1", "Q4_1"},
		{"-q5_0", "Q5_0"}, {"_q5_0", "Q5_0"}, {".q5_0", "Q5_0"},
		{"-q5_1", "Q5_1"}, {"_q5_1", "Q5_1"}, {".q5_1", "Q5_1"},
		{"-q8_0", "Q8_0"}, {"_q8_0", "Q8_0"}, {".q8_0", "Q8_0"},
		// Then simpler patterns
		{"-q2", "Q2_K"}, {"_q2", "Q2_K"}, {".q2", "Q2_K"},
		{"-q3", "Q3_K_M"}, {"_q3", "Q3_K_M"}, {".q3", "Q3_K_M"},
		{"-q4", "Q4_K_M"}, {"_q4", "Q4_K_M"}, {".q4", "Q4_K_M"},
		{"-q5", "Q5_K_M"}, {"_q5", "Q5_K_M"}, {".q5", "Q5_K_M"},
		{"-q6", "Q6_K"}, {"_q6", "Q6_K"}, {".q6", "Q6_K"},
		{"-q8", "Q8_0"}, {"_q8", "Q8_0"}, {".q8", "Q8_0"},
	}
	for _, p := range simplifiedPatterns {
		if strings.HasSuffix(base, p.suffix) {
			return p.quant
		}
		if strings.Contains(base, p.suffix+"-") || strings.Contains(base, p.suffix+"_") || strings.Contains(base, p.suffix+".") {
			return p.quant
		}
	}

	return "unknown"
}

func (r *Registry) detectParameters(path string) string {
	name := filepath.Base(path)

	// Common parameter sizes
	sizes := []string{"7B", "13B", "30B", "65B", "70B", "1B", "3B"}

	for _, size := range sizes {
		if contains(name, size) {
			return size
		}
	}

	return "unknown"
}

func (r *Registry) detectModelType(modelID, path string) string {
	name := strings.ToLower(filepath.Base(path))
	modelIDLower := strings.ToLower(modelID)

	// Check against catalog first
	catalog := DefaultCatalog()
	for _, entry := range catalog.Models {
		if strings.ToLower(entry.ID) == modelIDLower {
			if entry.Type != "" {
				return entry.Type
			}
		}
	}

	// Detect based on filename patterns
	embeddingKeywords := []string{"embed", "bge", "e5", "minilm", "nomic", "sentence", "gte"}
	for _, keyword := range embeddingKeywords {
		if strings.Contains(name, keyword) {
			return "embedding"
		}
	}

	// Detect VLM (Vision Language Models)
	vlmKeywords := []string{"llava", "bakllava", "yi-vl", "moondream", "vision", "minicpm-v", "qwen-vl", "mmproj"}
	for _, keyword := range vlmKeywords {
		if strings.Contains(name, keyword) {
			return "vlm"
		}
	}

	// Default to LLM
	return "llm"
}

func contains(s, substr string) bool {
	return len(s) >= len(substr) && (s == substr ||
		(len(s) > len(substr) &&
			(s[:len(substr)] == substr ||
				s[len(s)-len(substr):] == substr ||
				containsMiddle(s, substr))))
}

func containsMiddle(s, substr string) bool {
	for i := 0; i <= len(s)-len(substr); i++ {
		if s[i:i+len(substr)] == substr {
			return true
		}
	}
	return false
}
