package agents

import (
	"encoding/json"
	"testing"
)

func TestConversationNativePreferenceRequiresExplicitValidPair(t *testing.T) {
	for _, r := range []ResourceRestrictions{
		{ComputerScope: "desktop"}, {ComputerApprovalMode: "full_task"},
		{ComputerScope: "terminal", ComputerApprovalMode: "full_task"}, {ComputerScope: "selected_window", ComputerApprovalMode: "unknown"},
	} {
		if validateConversationPreferences(ConversationPreferences{Restrictions: r}) == nil {
			t.Fatal("accepted invalid computer preference", r)
		}
	}
	prefs := ConversationPreferences{Restrictions: ResourceRestrictions{ComputerScope: "selected_window", ComputerApprovalMode: "scoped_changes"}}
	if validateConversationPreferences(prefs) != nil || validateProjectPreferences(prefs, nil) == nil {
		t.Fatal("native restrictions accepted at wrong scope")
	}
}

func TestConversationPreferencePrecedenceAndRestrictionPersistence(t *testing.T) {
	no := false
	conversation := ConversationPreferences{Model: "selected", Restrictions: ResourceRestrictions{Computer: &no, ComputerScope: "selected_window", ComputerApprovalMode: "ask_every_time"}}
	profile := &AgentProfile{Settings: ProfileSettings{Model: "profile"}}
	project := ConversationPreferences{Model: "project"}
	user := ConversationPreferences{Model: "user"}
	service := ConversationPreferences{Model: "service"}
	for _, tc := range []struct{ request, conversationModel, want, source string }{{"override", "selected", "override", "request"}, {"", "selected", "selected", "conversation"}, {"", "", "profile", "profile"}} {
		conversation.Model = tc.conversationModel
		e := ResolveConversationPreferences(tc.request, conversation, profile, project, user, service)
		if e.Model != tc.want || e.Provenance["model"] != tc.source || e.Restrictions.Computer == nil || *e.Restrictions.Computer {
			t.Fatal("incorrect precedence", e)
		}
	}
	m, _, scope, c := controlFixture(t)
	configure := ConversationCommand{RequestID: "restricted", TargetID: c.ID, ExpectedRevision: 1, Kind: "configure_conversation", Payload: ConversationCommandPayload{Preferences: &conversation}}
	if _, err := m.ApplyConversationCommand(scope, configure); err != nil {
		t.Fatal(err)
	}
	configure.RequestID = "change-model"
	configure.ExpectedRevision = 2
	configure.Payload.Preferences = &ConversationPreferences{Model: "another"}
	if _, err := m.ApplyConversationCommand(scope, configure); err != nil {
		t.Fatal(err)
	}
	reloaded := NewManagerWithPersistence(nil, nil, nil, m.dataDir)
	saved, err := reloaded.Conversation(scope, c.ID)
	if err != nil || saved.Preferences.Restrictions.Computer == nil || *saved.Preferences.Restrictions.Computer || saved.Preferences.Restrictions.ComputerScope != "selected_window" || saved.Preferences.Restrictions.ComputerApprovalMode != "ask_every_time" {
		t.Fatal("restriction lost on model edit/reload", saved, err)
	}
}

func TestOwnerCanChangeComputerPreferenceWithoutSubmittingWork(t *testing.T) {
	m, _, scope, c := controlFixture(t)
	r := ResourceRestrictions{ComputerScope: "selected_window", ComputerApprovalMode: "ask_every_time", Knowledge: &[]string{}}
	cmd := ConversationCommand{Kind: "configure_conversation", TargetID: c.ID, RequestID: "review-window",
		ExpectedRevision: c.Revision, Payload: ConversationCommandPayload{Preferences: &ConversationPreferences{Model: "local", Restrictions: r}}}
	first, err := m.ApplyConversationCommand(scope, cmd)
	if err != nil {
		t.Fatal(err)
	}
	cmd.ExpectedRevision = first.Revision
	cmd.RequestID = "review-desktop"
	cmd.Payload.Preferences.Restrictions = ResourceRestrictions{ComputerScope: "desktop", ComputerApprovalMode: "full_task"}
	receipt, err := m.ApplyConversationCommand(scope, cmd)
	if err != nil {
		t.Fatal(err)
	}
	got := receipt.Conversation.Preferences.Restrictions
	if got.ComputerScope != "desktop" || got.ComputerApprovalMode != "full_task" || got.Knowledge == nil || len(*got.Knowledge) != 0 || receipt.Work != nil {
		t.Fatalf("unexpected owner preference change: %+v", receipt)
	}
	retry, err := m.ApplyConversationCommand(scope, cmd)
	if err != nil || retry.Revision != receipt.Revision {
		t.Fatalf("retry changed revision: %+v, %v", retry, err)
	}
	cmd.RequestID = "stale-choice"
	cmd.Payload.Preferences.Restrictions = r
	if _, err = m.ApplyConversationCommand(scope, cmd); err != ErrRunConflict {
		t.Fatalf("stale policy change returned %v", err)
	}
}

func TestControlExpiredCursorReturnsSnapshotAndRetainsAcceptedInput(t *testing.T) {
	m, r, scope, c := controlFixture(t)
	command := ConversationCommand{RequestID: "retained-input", TargetID: c.ID, ExpectedRevision: 1, Kind: "create_work", Payload: ConversationCommandPayload{Input: &ConversationInput{Content: "Keep the accepted instruction"}}}
	receipt, err := r.AdmitConversationWork(scope, command, "model", taskConfig())
	if err != nil {
		t.Fatal(err)
	}
	if err = m.RetainControlEvents(scope, c.ID, "conversation", receipt.EventCursor); err != nil {
		t.Fatal(err)
	}
	page, err := m.ControlEvents(scope, c.ID, "conversation", 0, 100)
	if err != nil || !page.HistoryGap || len(page.Events) != 0 || page.NextCursor != receipt.EventCursor {
		t.Fatal("missing explicit gap", page, err)
	}
	var snapshot Conversation
	if err = json.Unmarshal(page.Snapshot, &snapshot); err != nil || snapshot.Revision != 2 || snapshot.FocusedWorkID != receipt.Work.ID {
		t.Fatal("wrong gap snapshot", snapshot, err)
	}
	db, err := m.controlDatabase()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var count int
	if err = db.QueryRow(`SELECT COUNT(*) FROM agent_conversation_messages`).Scan(&count); err != nil || count != 1 {
		t.Fatal("event expiration erased history", count, err)
	}
	workPage, err := m.ControlEvents(scope, receipt.Work.ID, "work", 0, 100)
	if err != nil {
		t.Fatal(err)
	}
	if err = m.RetainControlEvents(scope, receipt.Work.ID, "work", workPage.NextCursor); err != ErrRunConflict {
		t.Fatal("pruned pending dispatch", err)
	}
}
