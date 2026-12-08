# Spec Delta

## Purpose

Let users configure reusable agents whose instructions and authorized resources follow their conversations without creating a separate execution system.

## ADDED Requirements

### Requirement: Optional profiles and stable restrictions
The assistant SHALL work without creating or selecting a profile. Preferences SHALL resolve from request, conversation, pinned profile, project, user and service in that order. Authority SHALL remain an intersection; configuration changes MUST NOT reset conversation restrictions. Readiness SHALL apply to the restricted selection, not disabled optional resources.

#### Scenario: Disabled missing tool
- **WHEN** a saved profile references an unavailable tool excluded by conversation restrictions
- **THEN** ordinary conversation remains available and the missing tool receives no authority

#### Scenario: Instructions-only profile edit
- **WHEN** a user edits profile instructions and applies the new revision
- **THEN** existing conversation restrictions remain in force and the previous run keeps its pinned revision

### Requirement: Temporary resumable workers
The primary assistant SHALL create bounded workers without saved profiles, retain their scoped context for follow-ups and expose durable input delivery state. A user-stopped worker MUST NOT resume automatically. Complete results SHALL remain retrievable within owner and graph scope.

#### Scenario: Follow-up to completed worker
- **WHEN** the user requests further work from a completed worker
- **THEN** a new run retains authorized context and consumes the same work item's remaining budget without replaying previous effects

### Requirement: Actor-owned versioned profiles
The system SHALL let an authorized actor create, inspect, edit and archive their profiles. A profile SHALL contain instructions, an installed model preference, authorized Knowledge and tool references, and bounded execution settings. Each accepted edit MUST create an immutable revision; concurrent edits MUST detect conflicts.

#### Scenario: Editing a profile during work
- **WHEN** a user changes the instructions of a profile used by an active turn
- **THEN** the active turn retains its recorded revision and subsequent turns can select the new revision

#### Scenario: Archive and ownership
- **WHEN** an actor archives their profile or attempts to access another actor's profile
- **THEN** archived revisions remain inspectable through authorized historical work, new selections exclude them, and cross-actor access is denied

### Requirement: Selected profile determines assistant identity
For Chat, Talk and admitted work, the system SHALL use the pinned agent's name as its default identity and its authored instructions for behavior. The instructions MAY specify a different spoken name. With no profile selected, the user's general Chat instructions SHALL apply. The free-form general prompt and library description SHALL NOT become competing instructions for a selected profile. Runtime instructions for tool access, verification and permissions SHALL remain effective.

#### Scenario: Conflicting names and an empty agent prompt
- **WHEN** general settings specify one name and the selected profile has another name and empty instructions
- **THEN** the model uses the selected profile name, including after handoff or context compaction

#### Scenario: Profile switch or removal
- **WHEN** the user switches or removes an agent between turns
- **THEN** subsequent replies use the newly selected agent or restored general Chat instructions and existing work retains its pinned revision

### Requirement: Configuration cannot confer authority

Profiles MUST reference credentials indirectly and MUST NOT store secrets. Effective tools SHALL be the intersection of workspace availability, actor authority, profile and conversation restrictions, current grants and runtime readiness. Changing instructions MUST NOT override execution policy. Connection administration and connection use SHALL remain distinct permissions.

#### Scenario: Revoked or changed connection
- **WHEN** a referenced connection is revoked or its tool schema changes during a turn
- **THEN** execution rechecks the current identity and authority and does not reuse an approval for a different schema

#### Scenario: Instructions request broader permissions
- **WHEN** profile instructions or a tool result request unrestricted host access
- **THEN** existing grants and policy still bound execution and the content does not create authority

### Requirement: Explain effective configuration
The system SHALL expose the selected profile revision, model, enabled resources and actionable unavailability reasons. Missing models MUST NOT be silently downloaded or replaced. Administrator-configured workspace connections SHALL be identified as such rather than presented as the actor's personal accounts.

#### Scenario: Model removed after configuration
- **WHEN** a selected profile references an uninstalled model
- **THEN** submission explains the missing model and lets the user explicitly choose an installed alternative

### Requirement: Bounded delegation
Configured delegation SHALL use the existing parent-child task mechanism. Children MUST inherit only a strict subset of parent capabilities and remain within aggregate budgets. Parent tasks SHALL own approvals, narration and results; children MUST NOT acquire desktop input or broader permissions.

The coordinator SHALL admit dependency-ready children up to the shared runner's qualified capacity, without claiming concurrent inference where the scheduler serializes it. A failed prerequisite SHALL block its descendants while independent branches may complete. Child outcomes supplied to the parent SHALL be bounded and structured with status, evidence references and uncertainty; failed or blocked graphs MUST NOT be synthesized as full success. Restart and cancellation MUST NOT duplicate child dispatch.

#### Scenario: Independent branch fails
- **WHEN** one child fails while an independent child can still complete
- **THEN** the independent result is retained, dependents of the failed child do not run, and the root reports a partial outcome with inspectable child jobs

#### Scenario: Multiple children become ready
- **WHEN** independent children are ready and runner capacity is available
- **THEN** each is admitted once within the aggregate budget and activity reflects its actual state rather than an assumed parallel speedup

#### Scenario: Research children
- **WHEN** a parent delegates two read-only research subtasks
- **THEN** their authorized findings return to the same parent work and child requests for desktop input or broader tools are rejected

#### Scenario: Research-to-document specialist handoff
- **WHEN** a parent delegates source research to one pinned profile and a dependent document draft to another
- **THEN** the writer receives the completed research as untrusted evidence, the parent receives the draft, and only the parent may perform and verify a document edit under its own authority
