package computer

import (
	"context"
	"encoding/json"
	"strings"
)

// Only the private Electron supervisor supplies Root after matching both live
// grants to this task. Neither the runner nor the model supplies a local path.
type SavedDocument struct {
	Root         string `json:"root"`
	Name         string `json:"name"`
	RootIdentity string `json:"root_identity"`
	FileIdentity string `json:"file_identity"`
	Revision     string `json:"revision"`
	Bytes        int    `json:"bytes"`
	OperationID  string `json:"operation_id"`
	Snapshot     string `json:"snapshot"`
}

type SavedDocumentOpener interface {
	ReopenSavedDocument(context.Context, ControlBinding, SavedDocument) (*DocumentReference, error)
}

func (s SavedDocument) Step(binding ControlBinding) (BoundedStep, error) {
	if !digestID(s.Revision) || !opaqueID(s.OperationID) || !opaqueID(s.Snapshot) || s.Root == "" ||
		len(s.Root) > 4096 || s.Name == "" || len(s.Name) > 180 || strings.ContainsAny(s.Name, `/\:`) ||
		!opaqueID(s.RootIdentity) || !opaqueID(s.FileIdentity) || s.Bytes < 0 || s.Bytes > 16<<20 {
		return BoundedStep{}, ErrInvalidControl
	}
	data, err := json.Marshal(s)
	if err != nil {
		return BoundedStep{}, err
	}
	intent := DocumentTextDigest(string(data))
	id := DocumentTextDigest("reopen saved document " + s.OperationID)
	action := PreparedControlAction{ID: id, Operation: Operation{Kind: "open_saved_document", Element: intent}, ControlIdentity: s.FileIdentity, Precondition: intent, ExpectedChange: s.Revision, ApprovalClass: ActionConsequential}
	return BoundedStep{ID: id, Binding: binding, Actions: []PreparedControlAction{action}}, nil
}
