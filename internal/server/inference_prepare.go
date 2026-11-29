package server

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/execution"
	"github.com/takuphilchan/offgrid-llm/internal/inference"
	"github.com/takuphilchan/offgrid-llm/internal/sessions"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

// Preparation uses ordinary chat authority and admission, never management
// authority or a default-model write. Prefix evaluation discards its probe token,
// creates no conversation and grants no tools.
func (s *Server) handleInferencePrepare(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeError(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	var request struct {
		ResponseProfile  string                   `json:"response_profile,omitempty"`
		Model            string                   `json:"model"`
		Agent            *sessions.AgentSelection `json:"agent,omitempty"`
		RequestWorkspace bool                     `json:"request_workspace,omitempty"`
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&request) != nil || decoder.Decode(new(any)) != io.EOF || request.Model == "" ||
		(request.ResponseProfile != "" && request.ResponseProfile != "interactive" && request.ResponseProfile != "extended") ||
		request.RequestWorkspace && request.Agent == nil || request.Agent != nil && (request.Agent.ID == "" || request.Agent.Revision < 1) {
		writeError(w, "A model ID is required; preparation accepts no prompt or tool controls", http.StatusBadRequest)
		return
	}
	if err := s.authorizeChat(r.Context(), &api.ChatCompletionRequest{Model: request.Model}); err != nil {
		writeServiceError(w, err)
		return
	}
	metadata, err := s.localChatMetadata(request.Model)
	if err != nil || metadata.Format != "" && metadata.Format != "gguf" {
		writeErrorWithCode(w, "Selected chat model is unavailable for preparation", http.StatusBadRequest, "model_unavailable")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Minute)
	defer cancel()
	ctx = inference.WithSchedulingScope(inference.WithLocalRuntimeOnly(ctx), inference.SchedulingScope{Actor: modelActor(r), Background: true})
	started := time.Now()
	window := s.chatContextWindowForModel(request.ResponseProfile, request.Model)
	var config agents.AgentConfig
	if request.Agent != nil {
		if s.agentRunner == nil || s.agentManager == nil {
			writeJobReadError(w, agents.ErrRunStorage)
			return
		}
		job := jobSubmitRequest{Model: request.Model, ProfileID: request.Agent.ID, ProfileRevision: request.Agent.Revision, ResponseProfile: request.ResponseProfile, DeferKnowledge: true}
		if job.ResponseProfile == "" {
			job.ResponseProfile = "interactive"
		}
		if request.RequestWorkspace {
			job.ExecutionRequestVersion = execution.AccessRequestVersion
		}
		var valid bool
		config, valid = s.resolveJobConfig(w, r.WithContext(ctx), &job)
		if !valid {
			return
		}
		window = config.ContextWindow
	}
	lease, err := s.acquireInferenceLease(ctx, request.Model, window, nil)
	if err != nil {
		writeServiceError(w, modelLoadError(err))
		return
	}
	defer lease.Release()
	prefixTokens := 0
	if preparer, supported := s.engine.(inference.PromptPrefixPreparer); supported {
		view := &agents.Task{Actor: s.agentActor(r), Model: request.Model}
		var messages []api.ChatMessage
		var tools []api.Tool
		var prefixErr error
		if request.Agent == nil {
			config = agents.AgentConfig{TaskFirst: true, DisableDelegation: true, AllowedCapabilities: s.profileToolCatalog(r)}
			s.configureConversationForeground(&config, nil)
			view.ConversationTurn = &agents.ConversationTurnBinding{}
			messages, tools, prefixErr = agents.ConversationPrefix(config)
		} else {
			messages, tools, prefixErr = s.agentRunner.InitialProfilePrefix(ctx, config, view.Actor, request.Model)
		}
		view.Config = config
		if prefixErr == nil {
			prefix := &api.ChatCompletionRequest{Model: request.Model, Messages: messages, Tools: tools, ToolChoice: "auto"}
			prefixErr = s.configureAgentRequest(ctx, prefix, view)
			if prefixErr == nil {
				prefixTokens, prefixErr = s.prepareConversationPrefix(ctx, lease, preparer, prefix)
			}
		}
		if prefixErr != nil {
			if contextErr := inferenceContextError(prefixErr); contextErr != nil {
				writeServiceError(w, contextErr)
			} else {
				writeServiceError(w, newCodedServiceError(http.StatusServiceUnavailable, "model_preparation_failed", "The model loaded but conversation preparation failed; retry preparation", prefixErr))
			}
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"model": request.Model, "prepared": true, "prefix_prepared": prefixTokens > 0, "prefix_tokens": prefixTokens, "context_window": window, "elapsed_ms": time.Since(started).Milliseconds()})
}
