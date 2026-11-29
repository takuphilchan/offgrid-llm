package agents

import "testing"

func TestOrdinaryConversationAnswerSettlesBeforeImmediateFollowup(t *testing.T) {
	m, r, scope, c := controlFixture(t)
	for i, id := range []string{"first", "immediate-followup", "third"} {
		input := acceptTestConversationInput(t, r, scope, c, id)
		task := finishTestConversationTurn(t, r, scope, c, input)
		settled, err := m.ConversationInput(scope, c.ID, input.ID)
		if err != nil || settled.State != "responded" || settled.AppliedAt == nil || settled.Incorporation != "answered" {
			t.Fatalf("reply %d was visible before ordinary incorporation: %+v, %v", i, settled, err)
		}
		c, err = m.Conversation(scope, c.ID)
		if err != nil {
			t.Fatal(err)
		}
		revision := c.Revision
		// A delayed/replayed maintenance pass cannot invalidate the revision
		// obtained for the user's immediate next input.
		if _, err = r.IncorporateConversationInput(scope, c.ID, input.ID, task.ID, "answered", 0); err != nil {
			t.Fatal(err)
		}
		after, err := m.Conversation(scope, c.ID)
		if err != nil || after.Revision != revision {
			t.Fatal("late settlement changed the follow-up fence", after, err)
		}
	}
}
