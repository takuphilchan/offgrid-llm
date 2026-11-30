package execution

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"unicode"
	"unicode/utf8"
)

const SaveDocumentTool = "workspace_save_document"

type DocumentSaveArguments struct {
	Name     string `json:"name"`
	ReadStep int    `json:"read_step"`
}

func ParseDocumentSave(raw json.RawMessage) (DocumentSaveArguments, error) {
	var a DocumentSaveArguments
	if decodeStrict(raw, &a) != nil || a.ReadStep < 1 || !utf8.ValidString(a.Name) || len(a.Name) > 180 ||
		!strings.EqualFold(filepath.Ext(a.Name), ".txt") || strings.HasPrefix(a.Name, ".") ||
		strings.TrimSpace(a.Name) != a.Name || strings.ContainsAny(a.Name, `/\:<>"|?*`) ||
		strings.IndexFunc(a.Name, unicode.IsControl) >= 0 || !filepath.IsLocal(a.Name) {
		return DocumentSaveArguments{}, ErrProtocol
	}
	return a, nil
}

// Reconciliation and the normal completion path accept only an exclusive create
// whose original request bytes match the reopened file's digest.
func DocumentSaveReceiptMatches(raw json.RawMessage, request Request, receipt Receipt) bool {
	a, err := ParseDocumentSave(raw)
	var payload FileWritePayload
	var written WriteResult
	if err != nil || decodeStrict(request.Arguments, &payload) != nil || payload.Path != a.Name ||
		payload.Revision != "" || !WriteReceiptMatches(request, receipt) ||
		json.Unmarshal(receipt.Result, &written) != nil || !written.Created {
		return false
	}
	// A Windows host can report a backslash path to a service in Linux.
	last := strings.LastIndexAny(written.Path, `/\`)
	return written.Path[last+1:] == a.Name
}
