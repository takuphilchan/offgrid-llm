# Spec Delta

## Purpose

Provide one clear conversation surface for agent work and a reusable configuration home, consistently across desktop, browser and terminal clients.

## ADDED Requirements

### Requirement: Conversation-first default and shared settings
CLI and UI SHALL start ordinary assistant conversation without mandatory profile setup and restore the same service-owned context/settings on resume. Specialization SHALL remain optional. Effective configuration and its provenance SHALL be inspectable without exposing credentials.

#### Scenario: Resume across clients
- **WHEN** a CLI user resumes work created in the UI after a reload
- **THEN** context, restrictions and controls refer to the same canonical work without selecting an agent again

### Requirement: Canonical interactive source drafts
Canonical CLI conversation SHALL support the existing explicit file and image draft
commands through the owning session and canonical input service. Draft selection,
inspection, preparation and removal SHALL NOT submit input or delete saved sources.
The client SHALL require source capabilities before uploading or submitting and
retain source-only ordinary input, exact source revisions and shared model checks.
Unknown input receipts SHALL retain an immutable retry payload independently of
later draft edits; receipt recovery SHALL NOT repeat upload or inference.
New text SHALL NOT replace an unresolved source-bearing retry. An explicit local
discard SHALL explain that it does not cancel service work. A confirmed initial
validation rejection before admission MAY release the retry while retaining the
editable draft; a later rejection SHALL NOT erase earlier uncertainty.

#### Scenario: Attach sources during ordinary canonical conversation
- **WHEN** a user selects a file or image and submits ordinary text or an empty source-only caption
- **THEN** one canonical input references the owned file revision or selected image bytes
- **AND** no legacy generation path is used and accepted sources clear from the unchanged draft

#### Scenario: Edit a draft after an unknown input receipt
- **WHEN** an input response is lost, the user changes selected sources and explicitly retries the pending input
- **THEN** retry uses the original identity and complete source snapshot, observing an accepted receipt before any resubmission
- **AND** later draft edits are retained and no upload is repeated

#### Scenario: Unsupported sources or pending clarification
- **WHEN** a service lacks the necessary source capability or an input answering a pending clarification contains selected sources
- **THEN** the client reports the unsupported selection without silently dropping it or submitting another kind of request
- **AND** saved conversation controls and draft removal remain available

#### Scenario: Distinguish rejection from lost acceptance
- **WHEN** the initial submit receives a supported validation rejection before admission
- **THEN** a corrected draft can be submitted with a new input identity
- **AND** transport failures, server failures and receipt-inspection failures retain the original identity until explicit recovery or local discard

### Requirement: Eligible background work survives observation
Closing a client SHALL leave service-owned work running only while its authorized supervision remains available. Client-owned grants MUST NOT silently gain background lifetime. Reconnect SHALL observe existing work without recreating it.

#### Scenario: Closing an invocation-owned executor
- **WHEN** a CLI closes the host lease owned by that invocation
- **THEN** dependent work cannot continue dispatching through the expired grant and unrelated eligible service work remains observable

### Requirement: Profiles in Agents and work in Chat
Agents SHALL provide profile management and Chat SHALL provide profile selection, conversation and work. Job details SHALL remain a secondary inspector for the same canonical work. Existing job links MUST remain inspectable without restoring the retired agent page or resubmitting their prompts.

#### Scenario: Configure and use an agent
- **WHEN** a user creates a profile, attaches an authorized connection and selects it in Chat
- **THEN** subsequent turns show the selected agent and use its pinned configuration with activity displayed inline

### Requirement: Clear conversation hierarchy
User messages, assistant output and concise work activity SHALL form the primary reading flow. Tool payloads, context statistics and detailed verification SHALL be expandable. Manual outcome input MUST appear only for unresolved recovery, with the affected action explained, and MUST NOT be a normal task-completion requirement.

#### Scenario: Completed task
- **WHEN** requested work is verified
- **THEN** Chat presents its result and useful attachments with collapsed technical activity and no required outcome textarea

### Requirement: Accessible control surfaces
Controls SHALL follow existing monochrome design tokens and button conventions. Popovers MUST dismiss on outside click and Escape, restore focus, support keyboard and assistive technology, and fit short or narrow screens. Conversation and configuration SHALL support both themes, all nine locales, RTL and IME input.

#### Scenario: Short screen with keyboard input
- **WHEN** a keyboard user opens Tools on a short screen and presses Escape
- **THEN** all controls were reachable by scrolling, the popover closes and focus returns to its trigger without submitting text

### Requirement: Persistent task controls
Active computer work SHALL retain visible Pause, Take over and Stop controls across navigation. UI acknowledgment MUST distinguish a requested stop from confirmed stopped input. Voice input SHALL submit and steer the same work; speech MUST NOT grant additional access and narration SHALL remain parent-owned.

#### Scenario: Stop from another page
- **WHEN** a user navigates away from an active conversation and requests Stop
- **THEN** the control remains available and the UI shows stopping until the execution authority confirms stopping

### Requirement: Shared client contracts
CLI and Python clients SHALL manage profiles and submit or inspect the same conversations and canonical jobs through authenticated service APIs. Existing commands and endpoints MUST remain compatible adapters. Non-interactive clients SHALL expose structured pending-access, uncertainty and failure states without silently granting access.

#### Scenario: Cross-client inspection
- **WHEN** a CLI user inspects a job initiated in Chat
- **THEN** its identity, status, results and available recovery actions match Chat and inspection executes no work

### Requirement: One access control for Chat and Talk
The active input surface SHALL provide one entry point for the current approval policy and applicable desktop, folder and managed-browser access. A user SHALL be able to inspect access before speaking, and address pending access from Talk. Changing the input modality SHALL preserve the current selections. Choices and current authorization SHALL be distinguishable.

#### Scenario: A covered follow-up
- **WHEN** a subsequent request uses the same valid local authorization within its device, actor, workspace, policy and resource scope
- **THEN** OffGrid reuses the authorization for the requested work without prompting again and preserves task binding, verification and local Stop

#### Scenario: First use or a wider request
- **WHEN** an operation needs a new site, folder, permission level or host authorization
- **THEN** the input area identifies the missing access and lets the user review it locally or decline while remaining in the conversation
- **AND** merely opening the menu, loading a preference or supplying a model response cannot grant access

#### Scenario: The owner changes their mind
- **WHEN** the user explicitly changes the approval policy in an existing conversation
- **THEN** the system saves the choice for subsequent work using the reviewed conversation revision and preserves all unrelated settings
- **AND** an ordinary send, delayed admission or a stale client cannot silently broaden a prior choice

#### Scenario: Prepare the research sites before Talk
- **WHEN** the local owner reviews specific HTTPS sites and a network route in the input area before starting a task
- **THEN** the approved sites are visible and setup opens no browser or task
- **AND** the first valid matching task may open the requested page without a second confirmation, using its own task binding and verified policy

#### Scenario: A reply and a work handoff
- **WHEN** a conversation turn is admitted as ongoing work
- **THEN** Chat shows one compact work status until the worker has a real result
- **AND** transport receipts do not appear as assistant answers or spoken results, including on reload
- **AND** the operator can inspect the work, stop it, or review a genuine request directly from the input area

#### Scenario: An explicit choice on the Windows desktop
- **WHEN** the owner opens the access control on a matching Windows host and chooses Full access
- **THEN** one device-owned policy chooser records the user's decision and the native worker binds it to the current owner and workspace without a second confirmation window
- **AND** dismissing it grants nothing, an occupied desktop keeps its current task and a pending request cannot open a dialog by itself

#### Scenario: The installed desktop opens the composer menu
- **WHEN** a Windows user opens Computer access before a task or after granting session access
- **THEN** the input shows the compact policy choices with their explanations, a visible selection and one Settings entry for scope, folders and sites
- **AND** the device-owned choice uses the current application appearance, preserves keyboard operation and keeps its consent on the device
- **AND** browsing policy options does not announce an active permission review
- **AND** the installed desktop uses the same policy card before a grant, after granting Full and after narrowing access
- **AND** the closed control names the current policy or the pending access state, including when a saved Full preference has no live grant

#### Scenario: Return to Full after narrowing access
- **WHEN** an idle owner switches from a valid Full desktop session to scoped changes and then selects Full again
- **THEN** the scoped selection revokes the old grant, the next policy menu offers Full, and one explicit device-owned selection can grant a new session
- **AND** cancelling that selection preserves scoped changes with no Full grant

#### Scenario: The first desktop task offers a session choice
- **WHEN** the owner reviews a pending desktop request in Chat or Talk on a matching Windows host
- **THEN** one local review offers this task or this desktop session and dismissal grants neither
- **AND** a concurrent click and a matching existing grant result in one attachment, with the task's admitted action policy
- **AND** the composer distinguishes an owner decision from model preparation and an idle permission keeps ordinary chat available

#### Scenario: Conversation advances during a follow-up
- **WHEN** another result advances a conversation while a person submits new input
- **THEN** the client reconciles the original request and current conversation before retrying a still-equivalent submission
- **AND** committed replies appear when delivered, their task activity stays associated with the requesting input, and retries never repeat an accepted command

#### Scenario: A multi-step request needs a window choice
- **WHEN** a request to open an application and continue working encounters multiple equally matching windows
- **THEN** OffGrid asks which window the person means and retains the remaining goal
- **AND** a valid choice resumes the same work without repeating an observed launch, and a search result requires fresh evidence
