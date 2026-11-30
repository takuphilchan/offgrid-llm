package computer

import (
	"context"
	"testing"
)

func TestSavedDocumentDuplicateReceiptAndLocalStop(t *testing.T) {
	calls := 0
	supervisor, base, _ := nativeSupervisorFixture(t, func(_ context.Context, action PreparedControlAction) (ControlResult, error) {
		calls++
		return ControlResult{ActionID: action.ID, Outcome: "dispatched"}, nil
	})
	doc := SavedDocument{Root: "approved", Name: "packing.txt", RootIdentity: "root:1", FileIdentity: "file:1", Revision: DocumentTextDigest("12"), Bytes: 2, OperationID: "operation", Snapshot: "snapshot"}
	step, err := doc.Step(base.Binding)
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		grant, err := supervisor.Approve(step, func(BoundedStep) bool { return true })
		if err != nil {
			t.Fatal(err)
		}
		result, err := supervisor.Execute(step, grant.ID)
		if err != nil || len(result) != 1 || result[0].Outcome != "dispatched" || calls != 1 {
			t.Fatal(result, err, calls)
		}
	}
	// The same operation cannot be reused with a different target even if a
	// fresh native approval is obtained after a lost acknowledgement.
	doc.FileIdentity = "changed"
	changed, _ := doc.Step(base.Binding)
	grant, err := supervisor.Approve(changed, func(BoundedStep) bool { return true })
	if err != nil {
		t.Fatal(err)
	}
	if _, err = supervisor.Execute(changed, grant.ID); err == nil || calls != 1 {
		t.Fatal("replayed different file", err, calls)
	}
	supervisor.Revoke()
	if _, err = supervisor.Approve(step, func(BoundedStep) bool { return true }); err == nil {
		t.Fatal("revoked grant admitted a reopen")
	}
}
