package server

import (
	"errors"
	"net/http/httptest"
	"testing"

	"github.com/takuphilchan/offgrid-llm/internal/sessions"
)

func TestCanonicalProjectionRetriesOnlyTransientReadConflicts(t *testing.T) {
	for _, mode := range []string{"settled", "busy", "revoked"} {
		t.Run(mode, func(t *testing.T) {
			f := newConversationFixture(t)
			scoped := f.s.sessionHandlers.manager.WithAccess(sessions.Access{All: true})
			if _, err := scoped.AppendExchange("chat", "model", "Keep my source", "Saved answer", nil); err != nil {
				t.Fatal(err)
			}
			request := httptest.NewRequest("GET", "/v1/sessions/chat", nil)
			if _, err := f.s.migrateConversation(request, "chat"); err != nil {
				t.Fatal(err)
			}
			calls := 0
			f.s.sessionHandlers.admissionFault = func(stage string) error {
				if stage != "canonical_projection" {
					return nil
				}
				calls++
				if mode == "revoked" {
					return sessions.ErrKnowledgeUnavailable
				}
				if mode == "busy" || calls == 1 {
					return sessions.ErrTurnConflict
				}
				return nil
			}
			value, canonical, err := f.s.canonicalSessionProjection(request, "chat")
			if !canonical {
				t.Fatal("lost canonical identity")
			}
			switch mode {
			case "settled":
				if err != nil || calls != 2 || len(value.Messages) != 2 || value.Messages[1].Content != "Saved answer" {
					t.Fatal("did not recover the complete saved read", value, calls, err)
				}
			case "busy":
				if calls != 3 || !errors.Is(err, sessions.ErrTurnConflict) || value != nil {
					t.Fatal("unbounded or mixed read", calls, err)
				}
			case "revoked":
				if calls != 1 || !errors.Is(err, sessions.ErrKnowledgeUnavailable) || value != nil {
					t.Fatal("retried or concealed revoked access", calls, err)
				}
			}
		})
	}
}
