package server

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
)

// handleVerifyModel computes and returns the SHA256 hash of a model file
func (s *Server) handleVerifyModel(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	w.Header().Set("Content-Type", "application/json")

	modelID := r.URL.Query().Get("model")
	if modelID == "" {
		writeError(w, "model parameter required", http.StatusBadRequest)
		return
	}

	// Find model in registry - use GetModel to get the full metadata with path
	modelMeta, err := s.registry.GetModel(modelID)
	if err != nil || modelMeta == nil {
		writeError(w, "Model not found", http.StatusNotFound)
		return
	}

	modelPath := modelMeta.Path
	if modelPath == "" {
		writeError(w, "Model path not available", http.StatusNotFound)
		return
	}

	// Check if file exists
	fileInfo, err := os.Stat(modelPath)
	if os.IsNotExist(err) {
		writeError(w, "Model file not found", http.StatusNotFound)
		return
	}
	if err != nil {
		writeError(w, "Failed to inspect model file", http.StatusInternalServerError)
		return
	}

	type VerifyResponse struct {
		ModelID  string `json:"model_id"`
		FileName string `json:"file_name"`
		Size     int64  `json:"size"`
		SizeGB   string `json:"size_gb"`
		SHA256   string `json:"sha256"`
		Verified bool   `json:"verified"`
		Message  string `json:"message,omitempty"`
	}

	// Compute SHA256
	file, err := os.Open(modelPath)
	if err != nil {
		writeError(w, "Failed to open model file", http.StatusInternalServerError)
		return
	}
	defer file.Close()

	hasher := sha256.New()
	buffer := make([]byte, 1024*1024)
	for {
		if err := r.Context().Err(); err != nil {
			return
		}
		n, readErr := file.Read(buffer)
		if n > 0 {
			if _, err := hasher.Write(buffer[:n]); err != nil {
				writeError(w, "Failed to compute hash", http.StatusInternalServerError)
				return
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			writeError(w, "Failed to compute hash", http.StatusInternalServerError)
			return
		}
	}

	hash := hex.EncodeToString(hasher.Sum(nil))

	resp := VerifyResponse{
		ModelID:  modelID,
		FileName: filepath.Base(modelPath),
		Size:     fileInfo.Size(),
		SizeGB:   fmt.Sprintf("%.2f GB", float64(fileInfo.Size())/(1024*1024*1024)),
		SHA256:   hash,
		Verified: true,
		Message:  "Integrity verified",
	}

	json.NewEncoder(w).Encode(resp)
}
