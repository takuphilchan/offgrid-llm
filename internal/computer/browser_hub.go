package computer

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image/png"
	"net/url"
	"sync"
	"time"
)

var ErrSession = errors.New("computer session unavailable; pair the local companion again")
var ErrUncertain = errors.New("computer action outcome is uncertain; inspect the selected application before reconciling this task")
var ErrBrowserPrecondition = errors.New("browser precondition failed before input")
var ErrBrowserObservation = errors.New("browser observation failed without input")

type BrowserAction struct {
	ID            string              `json:"id"`
	Kind          string              `json:"kind"`
	Arguments     json.RawMessage     `json:"arguments"`
	Binding       *ControlBinding     `json:"binding,omitempty"`
	FileBinding   *BrowserFileBinding `json:"file_binding,omitempty"`
	Authorization string              `json:"authorization,omitempty"`
}
type BrowserReply struct {
	ID     string `json:"id"`
	Result string `json:"result"`
	Error  string `json:"error,omitempty"`
}
type BrowserSession struct {
	ID                   string            `json:"id"`
	Origin               string            `json:"origin"`
	ExpiresAt            time.Time         `json:"expires_at"`
	Remaining            int               `json:"remaining_actions"`
	State                string            `json:"state"`
	RunID                string            `json:"run_id,omitempty"`
	Actor                string            `json:"-"`
	Driver               string            `json:"driver,omitempty"`
	Target               *TargetIdentity   `json:"target,omitempty"`
	ApprovalMode         ApprovalMode      `json:"approval_mode"`
	SessionBound         bool              `json:"session_bound,omitempty"`
	SessionBoundEligible bool              `json:"-"`
	Desktop              *DesktopAuthority `json:"desktop,omitempty"`
	InputID              string            `json:"input_id,omitempty"`
	NativeFeatures       NativeFeatures    `json:"native_features,omitempty"`
	BrowserFeatures      BrowserFeatures   `json:"browser_features,omitempty"`
	BrowserOrigins       []string          `json:"browser_origins,omitempty"`
	authorized           bool
	token                [32]byte
	run                  string
	pending              *BrowserAction
	replies              chan BrowserReply
	delivered            bool
	seen                 time.Time
	stopped              bool
	browserWorkspace     string
}
type pairing struct {
	actor                 string
	expires               time.Time
	run, input, workspace string
	mode                  ApprovalMode
	sessionBound          bool
	browser               *browserPairScope
}

type transientCapture struct {
	actor, session, run string
	content             []byte
	expires             time.Time
}

// BrowserHub carries commands only. Agent checkpoints authorize and persist
// intent; the companion independently checks local consent and records dispatch.
// Restart invalidates all credentials and never resumes browser input.
type BrowserHub struct {
	// Configure before serving. Persist authenticated action results before
	// acknowledging delivery; the callback must not re-enter this hub.
	RecordReply func(actor, session, run string, action BrowserAction, reply BrowserReply) error
	mu          sync.Mutex
	pairs       map[string]pairing
	sessions    map[string]*BrowserSession
	captures    map[string]transientCapture
}

func NewBrowserHub() *BrowserHub {
	return &BrowserHub{pairs: map[string]pairing{}, sessions: map[string]*BrowserSession{}, captures: map[string]transientCapture{}}
}

func (h *BrowserHub) PairCode(actor string) (string, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.pairCodeLocked(pairing{actor: actor})
}

func (h *BrowserHub) PairTaskCode(actor, run, input, workspace string, mode ApprovalMode) (string, error) {
	return h.PairTaskCodeWithLifetime(actor, run, input, workspace, mode, false)
}

func (h *BrowserHub) PairTaskCodeWithLifetime(actor, run, input, workspace string, mode ApprovalMode, sessionBound bool) (string, error) {
	if !opaqueID(run) || !opaqueID(input) || !opaqueID(workspace) || !mode.Valid() || (sessionBound && mode != ApprovalFullTask) {
		return "", ErrControlScope
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.pairCodeLocked(pairing{actor: actor, run: run, input: input, workspace: workspace, mode: mode, sessionBound: sessionBound})
}
func (h *BrowserHub) pairCodeLocked(next pairing) (string, error) {
	for k, p := range h.pairs {
		if p.actor == next.actor || time.Now().After(p.expires) {
			delete(h.pairs, k)
		}
	}
	if next.actor == "" || len(h.pairs) >= 16 {
		return "", ErrSession
	}
	code := randomID() + randomID()
	next.expires = time.Now().Add(2 * time.Minute)
	h.pairs[code] = next
	return code, nil
}
func (h *BrowserHub) Pair(code, origin string, protocol int, modes ...ApprovalMode) (*BrowserSession, string, error) {
	mode := ApprovalAskEveryTime
	if len(modes) == 1 {
		mode = modes[0]
	} else if len(modes) > 1 {
		return nil, "", ErrControlApproval
	}
	u, err := url.Parse(origin)
	if origin != "offgrid-demo://research" && (err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || (u.Path != "" && u.Path != "/")) {
		return nil, "", fmt.Errorf("select one HTTPS origin without a path or credentials")
	}
	if protocol != ProtocolVersion {
		return nil, "", ErrSession
	}
	return h.PairBrowserFeatures(code, u.Scheme+"://"+u.Host, protocol, mode, BrowserFeatures{})
}

// PairNative is the protocol-2 path. A browser-v1 grant is never translated
// into application authority. The target is issued by the host; the host must
// still obtain independent local consent before observing or changing it.
func (h *BrowserHub) PairNative(code, title string, target TargetIdentity, protocol int, modes ...ApprovalMode) (*BrowserSession, string, error) {
	mode := ApprovalAskEveryTime
	if len(modes) == 1 {
		mode = modes[0]
	} else if len(modes) > 1 {
		return nil, "", ErrControlApproval
	}
	if protocol != ControlProtocolVersion || !target.valid() || target.Driver == "browser" || len(title) == 0 || len(title) > 1024 {
		return nil, "", ErrControlScope
	}
	return h.pair(code, title, target.Driver, &target, mode, false)
}

func (h *BrowserHub) PairDesktop(code string, target TargetIdentity, mode ApprovalMode) (*BrowserSession, string, error) {
	if target.Validate() != nil || target.Driver == "browser" || target.Surface != "desktop" || target.ProcessGeneration != target.ID {
		return nil, "", ErrControlScope
	}
	return h.pair(code, "Task desktop", target.Driver, &target, mode, true)
}

func (h *BrowserHub) pair(code, label, driver string, target *TargetIdentity, mode ApprovalMode, desktop bool, requested ...NativeFeatures) (*BrowserSession, string, error) {
	features := NativeFeatures{}
	if len(requested) > 1 {
		return nil, "", ErrControlScope
	}
	if len(requested) == 1 {
		features = requested[0]
	}
	if features.Validate() != nil || features.Documents != 0 && (target == nil || driver == "browser") {
		return nil, "", ErrControlScope
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.pairLocked(code, label, driver, target, mode, desktop, features, BrowserFeatures{}, nil)
}

func (h *BrowserHub) live(s *BrowserSession) bool {
	return !s.stopped && (s.SessionBound || time.Now().Before(s.ExpiresAt)) && time.Since(s.seen) < 30*time.Second
}

func (s *BrowserSession) exhausted() bool { return !s.SessionBound && s.Remaining <= 0 }
func (h *BrowserHub) session(actor, id string) (*BrowserSession, error) {
	s := h.sessions[id]
	if s == nil || s.Actor != actor || !h.live(s) {
		return nil, ErrSession
	}
	return s, nil
}
func (h *BrowserHub) List(actor string) []BrowserSession {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := []BrowserSession{}
	for _, s := range h.sessions {
		if s.Actor == actor && h.live(s) {
			copy := *s
			if s.Desktop != nil {
				authority := *s.Desktop
				copy.Desktop = &authority
			}
			copy.BrowserOrigins = append([]string(nil), s.BrowserOrigins...)
			if s.Target != nil {
				targetCopy := *s.Target
				copy.Target = &targetCopy
			}
			copy.State, copy.RunID = "ready", s.run
			if s.run != "" {
				copy.State = "in_use"
			}
			if s.Desktop != nil && !s.authorized {
				copy.State = "awaiting_consent"
			}
			if s.exhausted() {
				copy.State = "exhausted"
			}
			out = append(out, copy)
		}
	}
	return out
}

// Reserve before launching inference so simultaneous submissions cannot both
// acknowledge work on the same single-task browser session.
func (h *BrowserHub) Reserve(actor, id, run string) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	s, err := h.session(actor, id)
	if err != nil {
		return err
	}
	if run == "" || s.run != "" || s.exhausted() || (s.Desktop != nil && !s.authorized) {
		return ErrSession
	}
	s.run = run
	return nil
}

// ReserveTask supports retrying the attachment of a saved access request.
// It never makes a consumed session available to a different task.
func (h *BrowserHub) ReserveTask(actor, id, run string) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	s, err := h.session(actor, id)
	if err != nil {
		return err
	}
	if run == "" || (s.run != "" && s.run != run) || s.exhausted() || (s.Desktop != nil && !s.authorized) {
		return ErrSession
	}
	s.run = run
	return nil
}
func (h *BrowserHub) Check(actor, id, run string) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	s, err := h.session(actor, id)
	if err != nil {
		return err
	}
	if s.exhausted() || (s.run != "" && s.run != run) || (s.Desktop != nil && !s.authorized) {
		return ErrSession
	}
	return nil
}
func (h *BrowserHub) Stop(actor string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, s := range h.sessions {
		if actor == "" || s.Actor == actor {
			s.stopped = true
			select {
			case s.replies <- BrowserReply{Error: "session stopped"}:
			default:
			}
		}
	}
	for code, p := range h.pairs {
		if actor == "" || p.actor == actor {
			delete(h.pairs, code)
		}
	}
	for reference, capture := range h.captures {
		if actor == "" || capture.actor == actor {
			delete(h.captures, reference)
		}
	}
}

// StopSession revokes only this actor's selected execution authority. Other
// actors and unrelated jobs are not affected; delivered effects remain uncertain.
func (h *BrowserHub) StopSession(actor, id string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	s := h.sessions[id]
	if s == nil || s.Actor != actor {
		return
	}
	s.stopped = true
	select {
	case s.replies <- BrowserReply{Error: "session stopped"}:
	default:
	}
	for reference, capture := range h.captures {
		if capture.actor == actor && capture.session == id {
			delete(h.captures, reference)
		}
	}
}

// StoreCapture accepts an image only from the authenticated companion while
// the matching capture action is pending. The image remains in memory briefly;
// task history receives only an opaque reference.
func (h *BrowserHub) StoreCapture(token, actionID, observationID, mediaType string, width, height int, encoded string) (string, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	s, err := h.tokenSession(token)
	if err != nil || s.Driver != "browser" || s.pending == nil || !s.delivered || s.pending.ID != actionID || s.pending.Kind != "browser_capture" || !opaqueID(observationID) || mediaType != "image/png" {
		return "", ErrControlScope
	}
	var arguments struct {
		Observation string `json:"observation_id"`
	}
	if json.Unmarshal(s.pending.Arguments, &arguments) != nil || arguments.Observation != observationID || width < 1 || height < 1 || width > 8192 || height > 8192 || int64(width)*int64(height) > 32<<20 || len(encoded) > base64.StdEncoding.EncodedLen(5<<20) {
		return "", ErrInvalidControl
	}
	content, err := base64.StdEncoding.Strict().DecodeString(encoded)
	if err != nil || len(content) == 0 || len(content) > 5<<20 {
		return "", ErrInvalidControl
	}
	configuration, err := png.DecodeConfig(bytes.NewReader(content))
	if err != nil || configuration.Width != width || configuration.Height != height {
		return "", ErrInvalidControl
	}
	for reference, capture := range h.captures {
		if time.Now().After(capture.expires) || capture.session == s.ID {
			delete(h.captures, reference)
		}
	}
	reference := randomID()
	expires := s.ExpiresAt
	h.captures[reference] = transientCapture{actor: s.Actor, session: s.ID, run: s.run, content: append([]byte(nil), content...), expires: expires}
	return reference, nil
}

// ResolveCapture consumes one observation-bound image. It never exposes data
// to the renderer, task event stream, durable checkpoint, or another actor.
func (h *BrowserHub) ResolveCapture(actor, session, run, reference string) (string, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	capture, ok := h.captures[reference]
	if !ok || capture.actor != actor || capture.session != session || capture.run != run || time.Now().After(capture.expires) {
		delete(h.captures, reference)
		return "", ErrSession
	}
	delete(h.captures, reference)
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(capture.content), nil
}
func (h *BrowserHub) tokenSession(token string) (*BrowserSession, error) {
	digest := sha256.Sum256([]byte(token))
	for _, s := range h.sessions {
		if subtle.ConstantTimeCompare(digest[:], s.token[:]) == 1 && h.live(s) {
			return s, nil
		}
	}
	return nil, ErrSession
}
func (h *BrowserHub) Poll(token string) (*BrowserAction, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	s, err := h.tokenSession(token)
	if err != nil {
		return nil, err
	}
	s.seen = time.Now()
	if s.pending == nil || s.delivered {
		return nil, nil
	}
	s.delivered = true
	copy := *s.pending
	copy.Arguments = append(json.RawMessage{}, s.pending.Arguments...)
	if s.pending.Binding != nil {
		binding := *s.pending.Binding
		copy.Binding = &binding
	}
	if s.pending.FileBinding != nil {
		binding := *s.pending.FileBinding
		copy.FileBinding = &binding
	}
	return &copy, nil
}

func (h *BrowserHub) Heartbeat(token string) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	s, err := h.tokenSession(token)
	if err != nil {
		return err
	}
	s.seen = time.Now()
	return nil
}
func (h *BrowserHub) Reply(token string, reply BrowserReply) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	s, err := h.tokenSession(token)
	if err != nil {
		return err
	}
	s.seen = time.Now()
	if s.pending == nil || !s.delivered || s.pending.ID != reply.ID {
		return ErrSession
	}
	if len(reply.Result) > 48<<10 || len(reply.Error) > 1024 {
		return fmt.Errorf("computer result too large")
	}
	if h.RecordReply != nil {
		action := *s.pending
		action.Arguments = append(json.RawMessage(nil), action.Arguments...)
		if action.FileBinding != nil {
			binding := *action.FileBinding
			action.FileBinding = &binding
		}
		if err := h.RecordReply(s.Actor, s.ID, s.run, action, reply); err != nil {
			return err
		}
	}
	select {
	case s.replies <- reply:
		return nil
	default:
		return ErrSession
	}
}
func (h *BrowserHub) Execute(ctx context.Context, actor, id, run, call, kind string, args json.RawMessage) (string, error) {
	return h.ExecuteAuthorized(ctx, actor, id, run, call, kind, args, "")
}

func (h *BrowserHub) ExecuteAuthorized(ctx context.Context, actor, id, run, call, kind string, args json.RawMessage, authorization string) (string, error) {
	document, documentErr := documentTransportAction(kind, args)
	if documentErr != nil {
		return "", documentErr
	}
	limit := 16 << 10
	if document {
		limit = (128 << 10) + 256
	}
	if call == "" || run == "" || len(args) > limit {
		return "", ErrSession
	}
	h.mu.Lock()
	s, err := h.session(actor, id)
	if err != nil {
		h.mu.Unlock()
		return "", err
	}
	if s.pending != nil || s.exhausted() || (s.run != "" && s.run != run) || (s.Desktop != nil && !s.authorized) {
		h.mu.Unlock()
		return "", ErrSession
	}
	fileBinding, err := s.FileBinding()
	if err != nil {
		h.mu.Unlock()
		return "", err
	}
	// Dispatch is restricted by the enrolled driver, not by the model's choice
	// of tool name. Even internal callers cannot send native actions to v1.
	if kind == "browser_inspect" && (s.Driver != "browser" || s.BrowserFeatures.Discovery != 1) {
		h.mu.Unlock()
		return "", ErrControlScope
	}
	if BrowserWorkspaceTool(kind) && (s.Driver != "browser" || s.BrowserFeatures.Workspace != 1) {
		h.mu.Unlock()
		return "", ErrControlScope
	}
	if browserStructuredAction(kind, args) && (s.Driver != "browser" || s.BrowserFeatures.Structured != 1) {
		h.mu.Unlock()
		return "", ErrControlScope
	}
	if s.Driver == "browser" && !browserScopeAllows(s, kind, args) {
		h.mu.Unlock()
		return "", ErrBrowserPrecondition
	}
	if document && (s.NativeFeatures.Documents != NativeDocumentsVersion || s.Driver == "browser" || s.Target == nil) {
		h.mu.Unlock()
		return "", ErrDocumentUnavailable
	}
	if kind == "computer_reopen_saved_document" && (s.NativeFeatures.SavedDocument != 1 || s.Desktop == nil || s.Driver != "windows-uia") {
		h.mu.Unlock()
		return "", ErrControlScope
	}
	if !document && !sessionAllowsTool(s.Driver, kind) && !(s.Desktop != nil && desktopTool(kind)) {
		h.mu.Unlock()
		return "", ErrControlScope
	}
	s.run = run
	if !s.SessionBound && kind != "computer_prepare" && !((document || s.Desktop != nil) && desktopReadOnlyTool(kind)) {
		s.Remaining--
	}
	actionID := run + ":" + call
	s.pending = &BrowserAction{ID: actionID, Kind: kind, Arguments: append(json.RawMessage{}, args...), Authorization: authorization, FileBinding: fileBinding}
	if s.Target != nil {
		s.pending.Binding = &ControlBinding{Actor: actor, Task: run, Companion: s.ID, Session: s.ID, Target: *s.Target}
	}
	s.delivered = false
	h.mu.Unlock()
	defer func() { h.mu.Lock(); s.pending = nil; s.delivered = false; h.mu.Unlock() }()
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case reply := <-s.replies:
			if reply.ID != actionID {
				h.Stop(actor)
				return "", ErrUncertain
			}
			if reply.Error != "" {
				// A reply proves the companion is still connected. Validation,
				// policy, and stale-observation failures happen before native input
				// dispatch and must not be presented as a lost host or tear down an
				// otherwise healthy controller. Unknown and scope-breaking failures
				// remain terminal because their outcome cannot be established here.
				switch reply.Error {
				case "computer_browser_precondition_failed", "computer_browser_observation_failed":
					if s.Driver != "browser" {
						h.Stop(actor)
						return "", ErrUncertain
					}
					if reply.Error == "computer_browser_precondition_failed" {
						return "", ErrBrowserPrecondition
					}
					// Read-failure safety cannot be applied to a mutating action.
					if kind != "browser_observe" && kind != "browser_capture" && kind != "browser_verify" && kind != "browser_inspect" && kind != "browser_tabs" && !BrowserStructuredTool(kind) {
						h.Stop(actor)
						return "", ErrUncertain
					}
					return "", ErrBrowserObservation
				case "computer_target_not_selected":
					return "", ErrTargetNotSelected
				case "computer_application_not_ready":
					return "", ErrApplicationNotReady
				case "computer_focus_denied":
					// Only an enrolled Windows desktop can establish this outcome,
					// and only for a standalone foreground request.
					if s.Desktop != nil && s.Driver == "windows-uia" && kind == "computer_focus_window" {
						return "", ErrFocusDenied
					}
					h.Stop(actor)
					return "", ErrUncertain
				case "computer_document_changed":
					return "", ErrDocumentChanged
				case "computer_document_unavailable":
					return "", ErrDocumentUnavailable
				case "computer_document_incomplete":
					return "", ErrDocumentIncomplete
				case "computer_document_range_invalid":
					return "", ErrDocumentRange
				case "computer_document_composition_unstable":
					return "", ErrDocumentComposition
				case "computer_stale_observation":
					return "", fmt.Errorf("Selected application changed or its observation expired. Inspect it again before proposing new work: %w", ErrStaleObservation)
				case "computer_invalid_action", "computer_observation_required":
					return "", fmt.Errorf("The proposed control or action was invalid: %w", ErrInvalidControl)
				case "computer_approval_invalid":
					return "", fmt.Errorf("Local approval was declined, expired, or did not match the requested change: %w", ErrControlApproval)
				case "computer_prohibited_action":
					return "", ErrProhibitedAction
				case "computer_stale_target":
					h.Stop(actor)
					return "", fmt.Errorf("Selected application changed or its observation expired. Inspect it again before proposing new work: %w", ErrStaleObservation)
				case "computer_scope_violation":
					h.Stop(actor)
					return "", fmt.Errorf("The selected application or task scope could not be verified: %w", ErrControlScope)
				default:
					h.Stop(actor)
					return "", ErrUncertain
				}
			}
			return reply.Result, nil
		case <-ctx.Done():
			h.Stop(actor)
			return "", ErrUncertain
		case <-ticker.C:
			h.mu.Lock()
			live := h.live(s)
			h.mu.Unlock()
			if !live {
				h.Stop(actor)
				return "", ErrUncertain
			}
		}
	}
}
