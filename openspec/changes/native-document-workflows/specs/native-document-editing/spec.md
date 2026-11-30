# Spec Delta

## Purpose

Create and select identifiable documents or tabs, edit their intended text safely,
and verify the result while preserving existing documents and user input.

## ADDED Requirements

### Requirement: Native task lifetime under an explicit Full desktop session

On Windows, supported desktop tasks SHALL continue while their explicitly enabled Full desktop session remains authorized on the same connected service, workspace, actor and signed-in desktop. Task enrollment and local activation SHALL bind that lifetime to the specific run, input and live native worker. Individual step grants, exact target checks, Stop and the dispatch journal SHALL continue to govern each change.

#### Scenario: Editing beyond the ordinary task limits

- **WHEN** the same live Full-session editor task crosses an hour and 500 changes
- **THEN** its next allowed edit can proceed without another consent dialog or replaying any prior action
- **AND** Stop, loss of the worker or connection, lock and account or workspace changes end the associated authority

#### Scenario: A bounded task or older participant

- **WHEN** any participant lacks session lifetime support, the task has only one-task approval, or the owner chose a different policy
- **THEN** the service and local companion enforce the effective one-task limits, and a stored preference or narrower grant cannot acquire the longer lifetime

### Requirement: Spoken document continuation and verified export

The assistant SHALL preserve a previously verified native document as a reference for subsequent work in the same conversation and SHALL independently revalidate its identity, revision and current access before editing or exporting it. Export SHALL require complete host read-back and a current approved folder, and SHALL preserve existing files.

#### Scenario: Competing open documents
- **WHEN** the user returns from the browser with a second document open
- **THEN** the assistant re-observes the exact prior window, document and expected text revision before editing it
- **AND** a closed, changed, ambiguous or unavailable target requires clarification without input

#### Scenario: Saving an editor snapshot
- **WHEN** a user requests a new file inside their granted host folder
- **THEN** the assistant uses a complete verified native read, creates a new file exclusively, reopens it and checks its contents before reporting success
- **AND** a filename collision preserves the existing file and an uncertain save is never replayed automatically

#### Scenario: Opening the verified file in the selected editor

- **WHEN** an editor advertises saved-file reopening, its native task grant is current and the local user enabled reopening for the active writable folder
- **THEN** the desktop supervisor SHALL match the executor's full grant reference, account and workspace to its own live child and supply the approved folder through private IPC
- **AND** the opener SHALL reject changed, renamed or replaced files before activating the editor, including a replacement with identical contents
- **AND** verified editor reopening SHALL require the active file association and exact corrected text observed in the approved editor. An unavailable handoff, activation without read-back and uncertain dispatch SHALL remain distinguishable from a verified result
- **AND** recovery of the original save receipt SHALL never launch the editor again

### Requirement: Document operations require negotiated host support

The service SHALL expose document operations only when the connected host and
current surface support their semantics. Availability SHALL distinguish reading,
selection, creation, insertion and replacement. Missing features MUST NOT fall
back to arbitrary shortcuts, shell commands, global clipboard substitution or
unrestricted visual input.

#### Scenario: Older host or unsupported editor

- **WHEN** a host lacks the document contract or an editor lacks required structured capabilities
- **THEN** the requested operation reports the unsupported capability without input
- **AND** legacy tools retain their original scope without being claimed as equivalent document support

#### Scenario: Portable supported controls

- **WHEN** supported UIA, Accessibility or AT-SPI controls provide equivalent document capabilities
- **THEN** the shared identity, precondition, Unicode and evidence semantics apply
- **AND** unavailable task-wide launching or Wayland input is not implied

### Requirement: Document identity is separate from its window and editor control

Discovery SHALL identify the active document/tab and its editor separately from
the application window. Switching, replacing or closing a document SHALL
invalidate affected preparations and ranges, even if the window or editor control
is reused. Discovery MUST NOT activate tabs or infer identity from title text.

#### Scenario: Editor reused between tabs

- **WHEN** another tab becomes active while the same editor control remains alive
- **THEN** an edit prepared for the earlier document is rejected before input
- **AND** fresh discovery identifies the current document

#### Scenario: Duplicate titles or tab reordering

- **WHEN** two documents share a title or their tab order changes
- **THEN** selection uses the exact host-issued document identity rather than title or position
- **AND** a stale or ambiguous identity is rejected

#### Scenario: A selected editor exposes a single document without a tab group

- **WHEN** the local provider identifies one represented document and a unique editor within its complete accessibility tree
- **THEN** the host may read that document under the selected-window grant
- **AND** a replaced represented file, conflicting document, ambiguous editor or protected text invalidates the affected binding

#### Scenario: Incomplete discovery

- **WHEN** the host cannot establish a complete active-document/editor binding
- **THEN** it reports incomplete or unsupported document evidence
- **AND** omitted text or tabs are not assumed empty or absent

### Requirement: New document creation preserves existing work

A new-blank-document request SHALL use an authorized supported creation command
and verify the resulting distinct document and complete empty editor before
writing. It MUST NOT clear an existing document, close a tab, accept a discard/save
prompt, or select an arbitrary restored document to simulate creation.

#### Scenario: Existing unsaved documents

- **WHEN** the application already has disposable unsaved documents and the task requests a new blank document
- **THEN** only the newly verified document receives the requested text
- **AND** existing contents remain unchanged with no save or discard action

#### Scenario: Delayed creation or lost acknowledgment

- **WHEN** creation was dispatched but its result is delayed or acknowledgment is lost
- **THEN** OffGrid can inspect for its result without dispatching creation again
- **AND** unresolved creation effects remain uncertain rather than being replayed

#### Scenario: Blank inventory arrives out of order

- **WHEN** a complete blank-document read has a different observation ID but its native sequence or capture time fails to advance past the pre-creation inventory
- **THEN** OffGrid leaves creation unverified and requires a later read before writing to that document

#### Scenario: Creation opens a template or confirmation dialog

- **WHEN** the observed command does not produce a provably blank editable document
- **THEN** no text is entered automatically
- **AND** the task reports the actual intervening state without dismissing it blindly

#### Scenario: Browser tab lifecycle

- **WHEN** a supported native browser surface creates or selects a tab
- **THEN** the resulting tab is verified and bound independently of reused address or page controls
- **AND** blank-tab readiness is not evidence of search completion or permission to select a personal profile

### Requirement: Text operations have explicit noninterchangeable semantics

Insertion, selection replacement and whole-field replacement SHALL be distinct
operations. Each SHALL bind a current document, editor, content revision and
relevant caret/selection. Precondition changes MUST reject input. Selection
replacement MUST preserve surrounding text; insertion MUST NOT silently erase an
existing selection or document.

#### Scenario: Insert at a verified caret

- **WHEN** insertion targets an unchanged collapsed selection in the authorized document
- **THEN** the supplied text is inserted at that caret
- **AND** surrounding text is preserved

#### Scenario: Replace a selected range

- **WHEN** replacement targets an unchanged explicit selection
- **THEN** only that range is replaced
- **AND** a changed, invalid or unsupported range produces no input

#### Scenario: Concurrent typing or focus change

- **WHEN** the user types, changes selection, changes tabs or moves focus between preparation and dispatch
- **THEN** stale input is rejected or stopped at the next safe input boundary
- **AND** any input already dispatched is retained as potentially partial rather than undone or repeated automatically

### Requirement: Unicode and text completeness are preserved

Text input and read-back SHALL preserve the supplied Unicode without lossy
encoding, trimming or normalization. Range handling SHALL avoid splitting encoded
characters and unsupported selection boundaries. Truncation SHALL be explicit;
blankness and exact-match claims require complete relevant text evidence.

#### Scenario: Multilingual exact text

- **WHEN** the task enters `OffGrid test — café 日本語 12345` in a new blank document
- **THEN** independent read-back equals that exact text
- **AND** no save or existing-document mutation is used to obtain the result

#### Scenario: Non-BMP and combining text

- **WHEN** selected text includes emoji, combining characters, RTL text or line breaks
- **THEN** edit boundaries preserve their encoded contents across supported providers
- **AND** unsupported provider range mappings are refused rather than approximated

#### Scenario: Read limits or active composition

- **WHEN** text exceeds the supported complete-read limit or composition/selection stability cannot be established
- **THEN** the operation reports its limitation without claiming blankness or successful exact verification
- **AND** it does not overwrite the document to simplify verification

### Requirement: Edits use durable dispatch and document-bound evidence

Document changes SHALL pass existing task authorization, host preparation,
durable dispatch and independent read-back. Evidence SHALL bind the task,
session, document generation, editor, revision and intended result. A write
acknowledgment or echoed arguments MUST NOT count as verified text.

#### Scenario: Stale document with matching text

- **WHEN** another document happens to contain the expected text
- **THEN** its content cannot satisfy the original document's check
- **AND** reused editor identity alone cannot connect the evidence

#### Scenario: Worker crash during insertion

- **WHEN** input may have been partially dispatched before a worker crash
- **THEN** the existing journal and task retain uncertain effects
- **AND** restart, page navigation and model repair cannot repeat insertion

#### Scenario: Cancellation or failed persistence

- **WHEN** Stop is requested or preparation/result persistence fails
- **THEN** no new input is dispatched after acknowledged stopping
- **AND** unsaved evidence is not announced as verified completion

### Requirement: New typed actions carry mechanical verification intent

New tasks SHALL pin a versioned action contract under which trusted code derives
and persists a mechanical check from a validated observed typed action before
dispatch. Separate model-authored metadata calls SHALL NOT be required solely to
copy that action's arguments. This SHALL NOT authorize input or prove success.
Existing jobs and explicit caller expectations SHALL retain their semantics.

#### Scenario: Typed creation and exact edit
- **WHEN** a new-contract task proposes a supported observed creation or text edit
- **THEN** its check is bound to canonical target/document/preimage evidence and the persisted call identity before any dispatch
- **AND** independent read-back remains required; malformed or stale arguments dispatch nothing

#### Scenario: Failed persistence or resumed call
- **WHEN** check persistence fails or the same saved call is inspected after restart
- **THEN** failure prevents dispatch and existing call/check identities are not duplicated
- **AND** unknown or uncertain effects cannot be repeated through derivation

#### Scenario: Later authorized field changes
- **WHEN** independently verified action-bound text is changed by a later authorized operation
- **THEN** the earlier action receipt remains historical evidence rather than a permanent field invariant
- **AND** the later operation requires its own evidence; explicit caller checks are not silently replaced

#### Scenario: Legacy or unknown contract
- **WHEN** a saved job lacks the new action contract or contains an unknown version
- **THEN** absent versions retain prior behavior and unknown versions cannot execute

### Requirement: Document workflows remain bounded and transparent

Document tools SHALL use bounded observations and schemas, deterministic host
waiting and task-local references. The current UI SHALL distinguish application
readiness, document readiness, dispatched input and verified text without new
consent popups or duplicate tasks. Private document text MUST NOT enter general
logs or support bundles by default.

#### Scenario: Small-model continuation

- **WHEN** a workflow continues within an 8192-token model allocation
- **THEN** the original instruction, current document and pending evidence remain available within the enforced budget
- **AND** full histories remain retrievable without silently increasing allocation or dropping MCP tools

#### Scenario: Existing task interface

- **WHEN** a user navigates away and returns during document work
- **THEN** the same task and its evidence are displayed through the current UI
- **AND** navigation does not create, edit, approve or replay work

### Requirement: Canonical native preferences reach admitted work

The service SHALL persist an optional pair of requested native scope and approval policy in conversation restrictions and enforce both when admitting computer work. A preference SHALL grant no host access. Services supporting this pair SHALL advertise `conversation-computer-policy-v1`.

#### Scenario: Selected window and explicit approval survive a follow-up

- **WHEN** a computer-enabled conversation chooses selected-window access with per-action approval and a later spoken input creates work
- **THEN** the admitted task requests that scope and approval mode, rejects a full desktop attachment, and waits for an authorized matching local session
