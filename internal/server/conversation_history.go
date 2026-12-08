package server

import (
	"encoding/json"
	"net/http"
	"sort"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/computer"
	"github.com/takuphilchan/offgrid-llm/internal/sessions"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

type conversationHistoryEntry struct {
	at       time.Time
	messages []api.ChatMessage
	// Only authored replies have a producing profile to compare. Protocol
	// decisions and observations retain their original role and provenance.
	author *conversationReplyAuthor
}

type conversationReplyAuthor struct {
	profileID, digest, generalInstructions string
	revision                               int
}

func replyAuthor(config *agents.AgentConfig) conversationReplyAuthor {
	if config == nil {
		return conversationReplyAuthor{}
	}
	if p := config.Profile; p != nil {
		return conversationReplyAuthor{profileID: p.ID, revision: p.Revision, digest: p.Digest}
	}
	return conversationReplyAuthor{generalInstructions: config.ChatInstructions}
}

type conversationHistory struct {
	document       *computer.DocumentReference
	documentAt     time.Time
	savedDocuments map[verifiedFileIdentity]verifiedNativeDocument
	documentReads  []verifiedNativeDocument
	entries        []conversationHistoryEntry
	dependencies   []string
	inputs         map[string]api.ConversationInboxEntry
	before         int64
	forecastAt     time.Time
	forecastURL    string
}

func (h *conversationHistory) add(at time.Time, messages ...api.ChatMessage) {
	h.entries = append(h.entries, conversationHistoryEntry{at: at, messages: messages})
}

func (h *conversationHistory) addReply(at time.Time, content string, config *agents.AgentConfig) {
	author := replyAuthor(config)
	h.entries = append(h.entries, conversationHistoryEntry{at: at, messages: []api.ChatMessage{{Role: "assistant", Content: content}}, author: &author})
}

func (h *conversationHistory) sources(config agents.AgentConfig) {
	h.dependencies = append(h.dependencies, config.KnowledgeDependencies...)
	for _, doc := range config.KnowledgeDocuments {
		h.dependencies = append(h.dependencies, doc.ID)
	}
	for _, source := range config.KnowledgeSources {
		h.dependencies = append(h.dependencies, source.DocumentID)
	}
}

func (h *conversationHistory) apply(config *agents.AgentConfig) {
	if h.document != nil {
		config.PreviousDocument = h.document
		h.add(h.documentAt, api.ChatMessage{Role: "assistant", Name: api.HistoricalWorkState, Content: "Recorded native document verification is available. A request to read that document aloud, correct it or save it requires current work with the authorized host and fresh read-back."})
	}
	if h.forecastURL != "" {
		h.add(h.forecastAt, api.ChatMessage{Role: "assistant", Content: "Previously retrieved Open-Meteo forecast source: " + h.forecastURL + ". Answer page questions from fresh browser observations. If the chart only exposes axes, inspect its API URL section. Follow its observed data link in the managed browser when the data origin is approved."})
	} else if !h.forecastAt.IsZero() {
		h.add(h.forecastAt, api.ChatMessage{Role: "assistant", Content: "The latest weather lookup has no verified forecast source. Explain that to the user or clarify the location before opening a page."})
	}
	sort.SliceStable(h.entries, func(i, j int) bool { return h.entries[i].at.Before(h.entries[j].at) })
	current := replyAuthor(config)
	for _, entry := range h.entries {
		if entry.author != nil && *entry.author != current {
			// Keep the content for follow-up questions. A previous agent's
			// words must not be a demonstration of how this agent responds.
			reply := entry.messages[0]
			reply.Name = api.HistoricalAgentReply
			config.ConversationContext = append(config.ConversationContext, reply)
		} else {
			config.ConversationContext = append(config.ConversationContext, entry.messages...)
		}
	}
	seen := map[string]bool{}
	for _, id := range config.KnowledgeDependencies {
		seen[id] = true
	}
	for _, id := range h.dependencies {
		if id != "" && !seen[id] {
			config.KnowledgeDependencies = append(config.KnowledgeDependencies, id)
			seen[id] = true
		}
	}
}

func (h *conversationHistory) rememberForecast(task *agents.Task) {
	for i := len(task.Steps) - 1; i >= 0; i-- {
		step := task.Steps[i]
		if step.Type != "action" || step.ToolName != "weather_forecast" || !step.Timestamp.After(h.forecastAt) {
			continue
		}
		h.forecastURL, h.forecastAt = agents.ForecastSourceURL(step.ToolResult), step.Timestamp
		return
	}
}

// One history across imported exchanges, work and foreground turns. Input
// identities, never matching text, suppress duplicated prompts/corrections.
// All retrieval is observation-only; runner context accounting remains final.
func (s *Server) assembleCanonicalHistory(r *http.Request, c *agents.Conversation, beforeInput string, config *agents.AgentConfig, currentUtterance string) error {
	h := &conversationHistory{inputs: map[string]api.ConversationInboxEntry{}}
	scope := s.controlScope(r)
	if beforeInput != "" {
		input, err := s.agentManager.ConversationInput(scope, c.ID, beforeInput)
		if err != nil {
			return err
		}
		h.before = input.Sequence
		currentUtterance = input.Input.Content
	}
	for after := int64(0); ; {
		if err := r.Context().Err(); err != nil {
			return err
		}
		page, err := s.agentManager.ConversationInbox(scope, c.ID, after, 100)
		if err != nil {
			return err
		}
		for _, input := range page.Items {
			h.inputs[input.ID] = input
		}
		if !page.HasMore {
			break
		}
		after = page.NextCursor
	}
	if source, err := s.agentManager.ImportedConversationSource(scope, c.ID); err != nil {
		return err
	} else if len(source) > 0 {
		var legacy sessions.Session
		if err = json.Unmarshal(source, &legacy); err != nil {
			return agents.ErrRunStorage
		}
		if err = s.collectConversationHistory(&legacy, scope.Actor, true, h); err != nil {
			return err
		}
	}
	runs, err := s.agentManager.ConversationRuns(scope, c.ID)
	if err != nil {
		return err
	}
	work := &sessions.Session{Name: c.ID}
	for _, id := range runs {
		if task, found := s.agentManager.GetTask(id); found && task.Origin != nil {
			work.Jobs = append(work.Jobs, sessions.ConversationJobLink{JobID: id, TurnID: task.Origin.TurnID})
		}
	}
	if err = s.collectConversationHistory(work, scope.Actor, true, h); err != nil {
		return err
	}
	inputs := make([]api.ConversationInboxEntry, 0, len(h.inputs))
	for _, input := range h.inputs {
		if h.before == 0 || input.Sequence < h.before {
			inputs = append(inputs, input)
		}
	}
	sort.Slice(inputs, func(i, j int) bool { return inputs[i].Sequence < inputs[j].Sequence })
	for _, input := range inputs {
		if err = s.collectConversationInputHistory(scope, c.ID, input, h); err != nil {
			return err
		}
	}
	current, err := s.agentManager.Conversation(scope, c.ID)
	if err != nil {
		return err
	}
	if current.Revision != c.Revision {
		return agents.ErrRunConflict
	}
	h.selectNamedDocument(currentUtterance, config)
	h.apply(config)
	return nil
}
