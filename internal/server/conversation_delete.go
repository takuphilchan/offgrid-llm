package server

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/sessions"
)

// Explicit canonical identity/revision opt-in preserves the legacy write fence.
func (s *Server) deleteCanonicalConversation(w http.ResponseWriter, r *http.Request, name string, manifest *agents.ConversationImportManifest) {
	id := r.URL.Query().Get("canonical_id")
	revision, err := strconv.ParseInt(r.URL.Query().Get("revision"), 10, 64)
	choice := r.URL.Query().Get("work")
	if id != manifest.ConversationID {
		writeControlError(w, agents.ErrControlNotFound)
		return
	}
	if err != nil || revision < 1 || (choice != "" && choice != "retain" && choice != "stop") {
		writeControlError(w, agents.ErrControlCommand)
		return
	}
	unlock, available := s.sessionHandlers.tryLockSession(name)
	if !available {
		writeSessionError(w, sessions.ErrTurnConflict)
		return
	}
	defer unlock()
	scope := s.controlScope(r)
	deleted, err := s.agentManager.ConversationDeleted(scope, id)
	if err != nil {
		writeControlError(w, err)
		return
	}
	if !deleted {
		current, err := s.agentManager.Conversation(scope, id)
		if err != nil {
			writeControlError(w, err)
			return
		}
		if current.Revision != revision {
			writeControlError(w, agents.ErrRunConflict)
			return
		}
		if err := s.agentManager.CheckConversationDeletionInput(scope, id); err != nil {
			writeConversationDeletionError(w, err)
			return
		}
		runs, err := s.agentManager.ConversationRuns(scope, id)
		if err != nil {
			writeControlError(w, err)
			return
		}
		runs = append(runs, manifest.LegacyRunIDs...)
		if !s.prepareConversationDeletion(w, scope.Actor, runs, choice) {
			return
		}
	}
	err = s.sessionHandlers.scoped(r).DeleteCanonical(name, func() error {
		return s.agentManager.DeleteImportedConversation(scope, name, id, revision, choice == "retain")
	})
	if err != nil {
		writeConversationDeletionError(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"success": true, "work_retained": true})
}

func writeConversationDeletionError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, agents.ErrConversationHasWork):
		writeJobError(w, 409, "conversation_has_work", "Choose whether to stop active work or retain it in Activity before deleting.", false)
	case errors.Is(err, agents.ErrConversationInputPending):
		writeJobError(w, 409, "conversation_input_pending", "Accepted input is still pending. Open the conversation to stop or finish it, then retry deletion.", true)
	default:
		writeControlError(w, err)
	}
}

// Preserve each run's original outcome, including delegated work. Only the
// transcript and its attachments are removed by the subsequent delete.
func (s *Server) prepareConversationDeletion(w http.ResponseWriter, actor string, ids []string, choice string) bool {
	tasks := make([]*agents.Task, 0, len(ids))
	seen := make(map[string]bool)
	var collect func(string, string) bool
	collect = func(id, parent string) bool {
		if seen[id] {
			return true
		}
		seen[id] = true
		task, exists := s.agentManager.GetTask(id)
		if !exists || task.DeletedAt != nil {
			return true
		}
		if task.Actor != actor || (parent != "" && task.ParentID != parent) {
			writeControlError(w, agents.ErrControlNotFound)
			return false
		}
		tasks = append(tasks, task)
		for _, link := range task.ChildHistory {
			if !collect(link.ID, task.ID) {
				return false
			}
		}
		return true
	}
	for _, id := range ids {
		if !collect(id, "") {
			return false
		}
	}
	// Check the whole graph before the first Stop. A later known blocker
	// should not cancel some otherwise unrelated work during a failed delete.
	for _, task := range tasks {
		if hold := task.ConversationHold; hold != nil && len(hold.InputIDs) > 0 {
			writeConversationDeletionError(w, agents.ErrConversationInputPending)
			return false
		}
		if choice != "retain" && s.deletionWorkBlocked(w, task) {
			return false
		}
	}
	if choice == "retain" {
		return true
	}
	for _, task := range tasks {
		if deletionWorkFinished(task) {
			continue
		}
		if choice != "stop" {
			writeDeletionWorkConflict(w, task, "conversation_has_work", "Choose whether to stop active work or keep it in Activity.", false)
			return false
		}
		if s.agentRunner == nil {
			writeJobReadError(w, agents.ErrRunStorage)
			return false
		}
		_, err := s.agentRunner.StopForConversationDeletion(task.ID, actor)
		if errors.Is(err, agents.ErrRunConflict) {
			// A racing completion or the root's cascading Stop may already
			// have settled this job. Re-read without delivering another Stop.
			continue
		}
		if errors.Is(err, agents.ErrConversationInputPending) {
			writeConversationDeletionError(w, err)
			return false
		}
		if err != nil {
			writeJobCommandError(w, err)
			return false
		}
		if s.browserHub != nil {
			s.browserHub.StopTask(actor, task.ID)
		}
	}
	if choice == "stop" {
		for _, task := range tasks {
			current, exists := s.agentManager.GetTask(task.ID)
			if !exists {
				continue
			}
			if s.deletionWorkBlocked(w, current) {
				return false
			}
			if !deletionWorkFinished(current) {
				writeJobCommandError(w, agents.ErrRunConflict)
				return false
			}
		}
	}
	return true
}

func deletionWorkFinished(task *agents.Task) bool {
	return task.Status == agents.TaskCompleted || task.Status == agents.TaskFailed || task.Status == agents.TaskCancelled
}

func (s *Server) deletionWorkBlocked(w http.ResponseWriter, task *agents.Task) bool {
	// A cancellation can persist a terminal-looking status while its worker
	// is still exiting. Once the worker exits, an unknown effect stays unknown.
	draining := task.Status == agents.TaskCancelled || task.Status == agents.TaskUncertain
	if task.ControlPending || task.ProcessStopPending || (draining && s.agentRunner != nil && s.agentRunner.WorkerActive(task.ID)) {
		writeDeletionWorkConflict(w, task, "task_stop_pending", "Work is still settling. Try again shortly or keep it in Activity.", true)
		return true
	}
	if task.Status == agents.TaskUncertain {
		writeDeletionWorkConflict(w, task, "conversation_work_unconfirmed", "An earlier action has an unconfirmed outcome. Keep its record in Activity to delete this chat.", false)
		return true
	}
	return false
}

func writeDeletionWorkConflict(w http.ResponseWriter, task *agents.Task, code, message string, retryable bool) {
	detail := map[string]any{"code": code, "message": message, "retryable": retryable, "run_id": task.ID, "request_id": w.Header().Get("X-Request-ID")}
	if task.WorkID != "" {
		detail["work_id"] = task.WorkID
	}
	writeJSON(w, http.StatusConflict, map[string]any{"error": detail})
}
