# Design

## Approved replacement architecture (2026-11-12)

This section supersedes conflicting profile-first assumptions in the historical design below. Reuse the existing runner, broker, scheduler, storage owner and host journals; never add a client-local executor.

### Canonical state and configuration

Introduce actor/workspace-scoped stable project, conversation, work, run, worker-session, result and change-set IDs. A private default project requires no wizard. Projects contain context and preferences, never authority. Work can link to several authorized conversations without copying grants.

Extend agent SQLite with state, command deduplication, inboxes, events and outbox entries committed in one transaction before dispatch. Commands contain request_id, target_id, expected_revision, kind and typed payload; identical actor/request/digest retries return the original result and changed reuse conflicts. Cursor gaps return a snapshot. Reads and reconnect never dispatch. Versioned imports retain source manifests and explicitly switch canonical ownership; session JSON then becomes a compatibility projection. Large content stays in existing stores. Preserve legacy active runs and reject unsupported downgrades.

Preference precedence: explicit request, conversation, pinned optional profile, project, user, service. Authority intersects service/actor/resource policy, restrictions and live grants. Profile edits cannot reset conversation restrictions. An optional versioned .offgrid/project.toml contains non-secret preferences/references, no hooks, credentials or grants. Explain effective-setting provenance.

### Context, controls and collaboration

Persist requests, corrections, failures, partial outcomes and evidence references. Context assembly prioritizes trusted protocol/current request, user constraints, outstanding work/effects, recent exchanges and retrieved history against actual model accounting. Summaries retain source dependencies; revoked sources invalidate derived context. Keep conversation history, work evidence and opt-in memory separate. Share document/image admission with ordinary Chat and enforce model vision capability. Discovery authorizes before ranking, loads progressively and pins resource revisions.

Serialize the conversation inbox independently of scheduled work. Focused input fences affected mutations until incorporated; the ordinary model turn can answer, steer or create work without a classifier call. Side questions never replenish execution budget. Each work item has instruction_version and control_epoch; actions/change sets pin them. Corrections invalidate obsolete proposals; late results remain evidence, not automatic integration. Pause prevents dispatch and cancels generation while calls settle. Stop revokes dispatch and cancels owned processes without inference. Record late receipts without reviving stopped work. Restart repairs bookkeeping, never live grants or uncertain execution.

Worker sessions support create/message/inspect/wait/continue/close, durable deduplicated checkpoint application and follow-up runs under the same work budget. User-stopped workers require explicit user continuation. Assignments pin goals, outputs, resources, dependencies, instruction versions and budgets. Dependencies bind exact result revisions. Store full results once with scoped paging and bounded previews. Independent branch failures yield useful partial synthesis, or deterministic summaries when synthesis cannot run. No name/English-keyword forcing, unrestricted peer chatter, recursive workers or independent desktop control.

### Resource and execution contracts

Retain durable output/time reservations; add input/context costs, graph settlement, load/unload, tool/process/storage accounting. Refund only observed unused settled capacity. Reserve max(2, ceil(10% of model-call allowance)) for parent verification/response. Defaults are 30 model calls, four worker sessions, two active workers and one level, recorded as policy rather than schema limits. Fair actor/work queues admit three foreground then one eligible background request under contention. Controls bypass inference; waiting owns no inference slot. Acquire queue admission before runtime resources. Use the current qualified model unless an explicitly enabled installed-model pool and measurements justify a change. Preserve family/memory admission and scoped cache identities.

Trusted supervisors create narrowed per-worker sessions/cwd/process ownership/journals and bounded private copies. Preserve required dirty/untracked inputs and record exclusions; no writable hard links, implicit dependencies or credential exposure. Reuse versioned authorized environment templates. Preparation failure cannot silently fall back to shared-root workers. Working copies are not OS sandboxes.

The first environment increment freezes the existing allowed host environment
as `minimal-host-v1` at session construction. Child sessions inherit a copy;
command lookup uses its captured PATH/PATHEXT without implicit cwd search.
Before journaled local dispatch, schema 4 records the binding, operation/request
digest, selected executable/cwd and non-secret template descriptor. The descriptor
contains names and a values digest, not raw values. Record it in copy preparation
metadata too. Failed/altered publication blocks launch; existing session evidence
cannot adopt a changed environment on restart. Legacy receipts do not acquire
invented manifests. This is not executable-byte pinning, cache isolation, custom
template selection or permission to reconstruct a live grant.

Working-copy inventory and growth measurement must bound directory enumeration
before allocation, not only count entries after a whole-directory read. Preserve
deterministic manifest ordering and existing exclusion accounting. Open inspected
files relative to retained directory handles without following substituted links;
Unix opens must reject a substituted FIFO without waiting for a writer. Recheck
opened identity/type before reads or replacement sync. Cancellation and failed
measurement retain conservative reservations; post-dispatch errors retain the
displaced content and existing uncertain/conflict receipts.

New private copies persist native directory identity (including volume/device,
file/inode identity and creation/birth time) before copying input bytes. Explicit
cleanup requires a durable worker-use lease to be settled by the retained closed
supervisor, including proof of descendant exit. Restart cannot clear that lease.
Persist an opaque quarantine intent, move the directory without replacing a
destination, then verify its native identity before deleting any contents. A
raced replacement is retained in quarantine without rollback over newer data.
Inventory remains bounded and removals occur in postorder through the verified
root. A durable empty-directory checkpoint precedes final removal and capacity
settlement. Windows disposal targets the retained exact file/directory handle
and excludes writers. Unix pathname removal is admitted only in the detached
private namespace after worker settlement. Linux directory changes are synced;
Windows physical power-loss durability requires separate qualification.

The existing Windows Job owner retains the launched root and captured member
handles, waits for their actual exits, and compares retained membership with the
Job's lifetime process count. Accounting zero alone is not sufficient. Unobserved
members, failed launches, lost owner state and bounded history eviction cannot
erase uncertainty. Linux uses the shared exact namespace-init/pidfd owner, with
a pre-dispatch activation gate covering parent loss before PDEATHSIG is armed.
A pinned native supervisor supplies launcher/shell hashes through its private
worker startup environment; grant JSON and HTTP/model input cannot select them.
Nested sessions verify the pins and prepared workers inherit the same owner.
Init exit/reap permits settlement; missing ownership proof retains the lease.
Actual escape/nested/native-compiler evidence and remaining platform gates are
recorded in `docs/quality/evidence/worker-linux-namespace-2026-11-21.md`.
Replaced/recreated paths, unobserved content, cancellation and receipt failures
retain uncertainty and reserved capacity; restart never dispatches cleanup.
Legacy artifacts lacking ownership or settlement evidence remain inspectable
without automatic adoption. These safe intermediate restrictions do not close
the required complete descendant ownership, environment-template reuse or
background supervision contracts.

The Windows owner associates a private completion port before assigning the
suspended root. New-process notifications prompt immediate membership-validated
handle capture; they are discovery hints because Windows does not guarantee
delivery. A bounded, sequenced drain precedes final handle/count settlement.
Closing the port requires the owned monitor to stop. Missing notifications,
foreign/recycled process IDs and monitor failures cannot manufacture settlement.

Service completion indexes recorded processes by host/session/handle, not handle
text alone. Observations must match their recorded start. Terminal completion
requires a complete receipt, an exit code and versioned descendant-settlement
proof; another owner's result or an uncertain/dispatched receipt cannot satisfy
that requirement. Honest failed exits remain reportable without claiming success.

Change sets follow draft/sealed/validating/ready/applying/integrated, with conflict/validation_failed/partial/uncertain/abandoned alternatives. Validate combined candidate changes, assignment epochs, authority and preimages; journal each integration operation and quarantine deletes. A hash check followed by rename is insufficient: qualified backends must retain actual displaced contents and detect mismatches, preserving both versions without blind rollback. Unsupported replacement yields a reviewable change set. Multi-file integration is not atomic and retains per-file receipts.

Service-owned work can outlive a client only with live authorized background supervision. Existing client-owned grants retain their original lifetime. Feature flags stop new admission, not observation/recovery.

### Delivery and qualification

Tasks 8-14 implement the approved seven increments. Freeze regressions and model/hardware/usability cases before tuning. Require no mandatory agent setup, no classification call on simple answers, all deterministic continuity/control/authorization cases passing, and investigate unexplained single-agent overhead above 10% on matching qualified hardware. Model/native evidence remains separate from fixture success. No deployment, downloads, installed-app replacement, commits or publication are implied.

The default-admission increment makes the existing canonical input capability
available in normal configuration while retaining the explicit operator disable.
Clients continue to use explicit import and durable input commands; legacy APIs
retain their semantics and canonical ownership continues to reject stale legacy
writes. Response profile and output token options belong to the accepted input
envelope and are resolved before context-sensitive model qualification. Missing
options keep established canonical behavior for old envelopes; matching clients
send their visible response settings rather than silently dropping them.

Source-only ordinary input retains an empty user caption and validated source
references. It does not synthesize a user objective or relax correction/work
intent validation. Source validity, actor access, immutable revisions and model
vision checks remain shared with text-bearing admission and are rechecked at
preparation. The existing runner must accept this bounded foreground source case
without permitting empty generic jobs. Request options and source identities
remain part of retry comparison, including unknown transport outcomes.

Foreground discovery continues task 10.1 through the existing `task_find_tools`
control. New foreground admission retains a separately versioned ceiling of
capability identities before clearing executable grants. A service-owned metadata
callback intersects that ceiling with current actor/conversation/profile policy
and enabled provider identities. It must not contact host sessions, load resource
contents or invoke provider operations. Bounded search returns metadata marked
`work_admission_required`; it never populates the executable discovered-tool pins
or adds provider schemas to the foreground menu. The original tool schema and
native qualification guards stay unchanged. Historical turns without the new pin
retain their existing contract. Test ranking/paging, identity replacement, scope
revocation, restart, direct forged dispatch and zero provider/host calls. Tasks
10.1–10.3 stay open until their full client, control and qualification contracts
are supported by evidence.

Canonical interactive CLI source drafts reuse `ConversationFileDraft`,
`ChatImageCommand` and the authenticated owning-session attachment transport.
The canonical loop snapshots image bytes and immutable attachment references
into the existing input envelope; it does not call legacy generation or own a
second executor. Source capability checks precede upload and new submission.
The pending input remains detached from editable draft state. An acknowledgment
clears only the draft version that was submitted, preserving later changes.
Explicit retry first observes the existing canonical receipt, including after
admission is disabled. Answers to pending questions cannot silently absorb or
discard new sources. Historical source-bearing session import remains governed
by its existing migration gates rather than erasing old source history.
Unresolved source-bearing input blocks replacement text until exact retry
recovery or explicit `/discard-retry`. Discard forgets the local retry only and
explains that accepted work must be inspected/stopped through service controls.
An initial required-capability failure before POST or submit POST's 400/413/422
validation response releases the retry for a corrected draft; receipt-read
failures, identity conflicts, post-dispatch transport/5xx failures
and any rejection after prior uncertainty retain it. Receipt lookup precedes
fresh capability checks, so existing acceptance can be recovered after admission
or capability withdrawal without a second submission.

## Historical delivery design

## Context

See [proposal.md](proposal.md) for motivation and acceptance outcomes. The current React Chat uses persisted session turns; agent work uses a separate durable runner and SQLite store. `internal/server/agent_jobs.go` supplies task-first instructions, and `configureDesktopTask` in `desktop_computer_tools.go` replaces those instructions with a one-tool-per-response computer protocol. Workflow completion in `internal/agents/workflow_completion.go` is enabled by computer-session configuration, not evidence that the user requested an external outcome. The inference response format already permits messages as well as tool calls.

The registry composes native and MCP capabilities, but the model can still see irrelevant tools. Application context initially projects 40 entries; the host can report more. Existing history retrieval is available, but does not make requested-app lookup an explicit discovery operation. Ordinary built-in errors can occur after an executing marker is persisted, including path validation before any write. The generic failure path can consequently classify a known rejection as uncertain.

`TaskWorkspace.tsx` is the current detailed work UI. `ChatPage.tsx` already owns saved conversation streaming, Knowledge, voice and drafts. The retired in-memory coordinator and old agent renderer must remain retired. Native document providers, platform qualification and unfinished work remain owned by `native-document-workflows`. Use the architecture, client-contract and product-reliability documents as the ongoing authoritative guides.

## Goals / Non-Goals

**Goals:** one execution authority; durable links between different persistence stores; configurable behavior without configurable security bypasses; bounded model context; useful recovery based on evidence; a shared conversation projection usable by browser, desktop, CLI and Python.

**Non-Goals:** new native drivers, universal application support, replacing inference or speech engines, automatic model acquisition, new OAuth/secret-storage infrastructure, arbitrary command configuration, parallel desktop controllers, or asserting native-platform qualification from contract tests.

## Decisions

### 1. Conversation is a first-class runner result

Retain the existing runner and its answer/tool response protocol. Do not introduce a separate intent-classification model call on every turn or an English keyword router. The same inference step can answer, ask a clarification or propose an authorized action. Native actions remain serialized; the protocol must say that an action response contains at most one native action, rather than requiring every response to contain an action.

Separate available desktop authority from a task's requested execution scope. A Chat profile can enable computer discovery without attaching a desktop session before the model identifies relevant host work. Existing remembered Full access can satisfy the local grant step under its current identity and lifetime rules. Availability alone cannot create an application expectation or open an access-needed card.

Track intended external outcomes separately from grants. For a substantial task, persist a short plan and checks derived from the user request and subsequent corrections. These are model interpretations, not proof of authority or complete understanding. Pure conversation can finish without checks when there is no outstanding requested external outcome or unresolved dispatched work. Existing edit preconditions and required verification continue to apply once host work is proposed. A final answer must not clear unresolved effects.

After a verified final step, provide a compact completion state and a message option. Do not add a calculator call to express a sentence. Enforce explicit requested application constraints when resolving an observed identity. A conflicting app choice receives corrective feedback before dispatch. Test multilingual and mixed conversational/action requests rather than hardcoding the observed English prompts.

Alternative considered: forcing all tool-enabled turns through computer workflow checks. Rejected because permission is not task intent and the current greeting failure demonstrates the consequence.

### 2. Profiles configure behavior and resource restrictions

Add actor/workspace-scoped profiles alongside the durable agent store, using additive schema migrations. Logical fields are profile ID, owner, workspace, display name, description, archive status and current revision. Immutable revision records contain instructions, installed-model reference, authorized Knowledge references, tool/connection references, execution budgets, optional delegation-profile references, creation metadata and a digest. Writes use an expected revision for conflict detection.

At admission, resolve and pin the entire effective configuration, including child-profile revisions. Do not depend on a mutable profile row while a task runs. Archived profiles disappear from new selections but remain available through authorized historical work. Profile exports contain references and instructions, never credentials; imported references require local resolution and authority validation.

Compose instructions from versioned runner protocol, bounded profile instructions, user conversation and the current task stage. Keep policy enforcement in the broker and host. Replace brittle string replacement of protocol paragraphs with explicit composable sections and tested feature variants. Operators can edit persona/workflow instructions through profiles; they cannot disable grants, effects checks or actor isolation through text.

Effective capability authority remains the intersection of workspace configuration, actor permission, profile restrictions, conversation/task restrictions, current grants and model/runtime readiness. Stable capability identity includes provider, tool ID, schema revision/digest, execution location and reviewed policy classification. Recheck at execution. MCP annotations remain hints. A schema change invalidates affected approval identities; it does not silently widen a saved tool-set grant.

Keep personal profile ownership separate from connection ownership. The first implementation attaches only currently authorized connections and explicitly labels existing workspace-admin connections. It does not claim that those legacy credentials are personal OAuth credentials. New connection management uses the existing management authorization rather than giving Chat users admin rights.

Alternative considered: storing all configuration in a custom system-prompt string. Rejected because it cannot reliably express resource restrictions, revision history or credential ownership.

### 3. Coordinate existing session turns with held canonical jobs

Extend the existing turn submission contract with optional profile revision and restricted resource references. Plain text-only Chat retains its current path. A tool-enabled turn creates a canonical durable job even if it ends in an ordinary answer.

The coordinator uses these persisted stages:

1. Validate actor, profile and input. Persist a turn intent with an actor-scoped request ID and digest of normalized payload, including session, selected revision, model override, Knowledge and resource restrictions.
2. Create or retrieve a held job using that same identity. Held jobs cannot dispatch.
3. Persist the conversation/turn/job association.
4. Record admission complete and release the held job idempotently.
5. Project canonical job events into conversation activity.
6. Commit final conversation output once using the turn/job identity.

Use a unique job origin key and compare the payload digest on every retry. Same identity and different payload is a conflict. Persist enough journal state to distinguish accepted admission from an abandoned draft. Recovery can complete bookkeeping for a durably accepted submission, but cannot infer approval, replay an executing action or resume an interrupted job. Merely observing a page invokes no admission or release operation.

Session JSON and agent SQLite cannot share one transaction. Use atomic session replacement and an idempotent coordinator/outbox record, with fault injection before and after every write. If the final conversation write fails, the job remains the result authority; a recovery operation attaches its existing result without calling inference or tools again.

Conversation deletion consults linked active jobs. The user chooses stop-and-delete, waiting for confirmed stop, or retain work in the secondary inspector. Keep content-minimal deduplication tombstones independently of visible history. Retention must preserve existing workspace policy; deleting a title is never authorization to rerun its task.

Bound conversation history supplied to the runner: user messages, assistant outputs, selected authorized Knowledge and compact prior work summaries. Full native payloads and arbitrary MCP results do not become permanent system instructions. Pin model and profile per turn. A running-job correction is a persisted steering event applied at the next safe boundary; subsequent messages can start a new turn only when explicitly treated as new work. Voice uses the same submission/steering API.

Alternative considered: Chat creates jobs and immediately starts them, then saves the link. Rejected because a failed link write could leave unseen active work or duplicate submissions.

### 4. Discover relevant capabilities within the actual context budget

Authorize before relevance ranking. Present a bounded discovery summary and relevant tool schemas, retaining the ability to discover other authorized tools. Computer access adds capabilities and never removes MCP. Relevance is advisory; execution still requires the same policy checks. Keep provider and service/host execution location in the structured descriptor, not only prose.

Add requested-app lookup over the full host-issued catalog with bounded ranked matches and pagination. Match registered display names and aliases, including localized names. Do not synthesize executable paths or substitute a nearby alphabetic entry. Ask when multiple distinct applications genuinely match. Cache catalog results by host/catalog generation and invalidate on changes or restart.

Budget the actual model request, including tool schemas and the private tool-call envelope, rather than just visible conversation tokens. Reserve space for results and the response. Bound large MCP/native projections with explicit truncation, provenance, digest and authorized history retrieval. Preserve current user constraints, pinned configuration, outstanding action state and latest relevant evidence during compaction. If a viable request cannot fit, return a specific context limitation before dispatch.

Service artifacts and native documents are separate output types. Native document tasks discover negotiated document capabilities and use their preconditions and read-back. The existence or digest of an artifact does not prove that Notepad contains the requested text. Unsupported capability is a useful reported limit, not a reason to write an invented container path.

Alternative considered: exposing every tool and increasing context for every model. Rejected because small local models and hardware need bounded inputs, and larger context does not correct wrong execution locations or intent.

### 5. Classify effects at the trusted execution boundary

Retain durable intent/dispatch/result records. Return typed failures for validation that is proven to precede all effects: argument parsing, protected-path checks, authorization and unsupported operation checks. In particular, a path rejection before directory creation is not an uncertain write. Errors after directory creation, partial file writes, native input or remote dispatch require the appropriate partial/unknown classification. Do not mechanically convert every error into no effects.

Feed eligible pre-effect failures into the existing bounded proposal repair mechanism, up to three consecutive attempts. Unrelated reads do not reset the budget. Explain the actual argument, location or unavailable capability. On exhaustion, retain completed steps and an actionable failure rather than repeatedly prompting for the same access.

For uncertainty, query a trusted dispatch journal or perform permitted read-only observation before requiring manual reconciliation. A verification result must bind the relevant action, target and desired condition. A visible success-looking page alone cannot prove exactly-once submission. No recovery path may repeat an uncertain mutation to learn whether it succeeded.

Manual statements remain explicitly human-reported evidence with actor and timestamp. Preserve the original call arguments and unresolved checks. Free text such as done cannot automatically verify a document or an unrelated task outcome. The UI offers inspect, take over, stop and, only when needed, record-observation recovery. Resuming execution remains explicit at the existing boundary.

Alternative considered: hiding the outcome form or relaxing uncertain-action handling. Rejected because neither establishes what happened and both conceal useful evidence.

### 6. One conversation presentation, a profile library and a secondary inspector

Evolve the current `ChatPage` and `AgentPage`; do not restore the retired renderer. Chat's composer gets a compact agent selector beside existing model, Knowledge, Tools and voice controls. Show profile identity and current access in the composer without another configuration wall above the conversation. No profile selected preserves existing text-only Chat.

Chat renders user text and assistant output as messages. Active work uses one compact activity row with a concise current step, elapsed state and optional progress disclosure. Completed work shows the result and useful attachments. Technical payloads, context counts and detailed evidence are collapsed. Do not repeat the full prompt as an oversized task heading.

Agents becomes a profile library with create, edit, duplicate and archive actions. Profile editing groups identity/instructions, model/Knowledge, connections/tools and advanced budgets/delegation. Show effective capability location and unavailable reasons. Reuse connection-management components and their permissions from Settings; avoid copying a second connection administration implementation.

Keep a secondary Work inspector reachable from Chat, known work and old job links. Unlinked historical tasks remain inspectable there; navigation never creates a conversation or resubmits them. A linked job opens its conversation and focused activity when appropriate. Keep legacy APIs as adapters but never use a legacy page as a missing-feature fallback.

Persistent Pause, Take over and Stop controls remain in the shared app shell during computer control, including after navigating to profiles. Requested stopping and confirmed stopped remain visually different. Preserve local host stopping if the service is disconnected. No new consent dialog is added by profile selection.

Use the existing monochrome tokens, typography, border treatment and real button components. Draw default, running, approval, unavailable, failed, uncertain, partial and complete states before implementing the final composition. Verify desktop and narrow/short layouts, both themes, all nine locales, RTL, IME, keyboard order, focus restoration and concise screen-reader announcements. Spoken output remains parent-facing and does not narrate nested tool payloads.

Alternative considered: restyling the existing full task inspector as the primary Chat surface. Rejected because its repeated headings, forms and execution details would retain the current reading burden.

### 7. Extend delegation and clients through the same service

Use `internal/agents/coordination.go` and canonical child jobs. Resolve approved child profiles to immutable revisions, intersect their requested capabilities with the parent's authority and reviewed read-only delegation set, reject cycles and bound depth, child count, aggregate iterations and context consumption. Children cannot grant access, create overlapping desktop leases or speak independently. Aggregate their results and failures into the parent's compact activity.

The coordinator computes a ready set from persisted child statuses and dependencies. It claims ready children only while the runner has capacity; the shared inference scheduler may still serialize generation. A failed prerequisite prevents only descendants from running. Independent branches finish within the original budget, after which the parent receives a bounded structured outcome per child (status, result, evidence references and uncertainty). Failed or blocked graphs yield an explicit partial outcome rather than a success synthesis. The coordinator never restarts a child with uncertain effects. Parent and child state transitions remain durable before dispatch. CLI and Chat render live child status from canonical snapshots and use motion only for genuinely active work, with reduced-motion and noninteractive fallbacks.

Expose profile CRUD and optional turn/job origin fields in the service OpenAPI contract; generate TypeScript types and update Python methods. Extend existing `offgrid agent run/status/...` commands and add the explicit `offgrid agent profiles` namespace, avoiding the legacy template listing semantics. Add profile selection to the existing conversation client path. CLI profile flags are service references; never launch a CLI-local executor.

Interactive terminal output shows assistant text and compact progress, with an explicit details option. Structured non-interactive output represents pending access, failed, partial and uncertain states with documented exit semantics. Inspection and reconnect commands cannot approve or resume work. Unsupported server capability produces a compatibility explanation, never fallback to the retired orchestrator.

## Risks / Trade-offs

- Model semantic mistakes remain possible -> freeze the observed failures as regression cases and run installed-model evaluations separately from deterministic contracts. Typed arguments alone do not demonstrate useful agency.
- Two persistence stores can diverge -> held admission, unique origin identity, atomic session updates and fault injection at every transition; preserve result authority in the job.
- Profiles can appear to promise unavailable tools -> validate references on save and admission, show health separately from authority, and recheck immediately before execution.
- Large catalogs compete with conversation context -> authorize then bound discovery and results; measure actual request size and compaction, including tools.
- Changing the main work surface can hide active control -> shared-shell controls, legacy-link integration tests and observation-only navigation.
- Configurable instructions can contradict safeguards -> compose bounded instructions, record revisions and enforce authority outside model text.
- Native tests require actual supported desktops -> keep unrun Windows/macOS/Linux workflow checks explicitly unverified; synthetic hosts and compilation do not qualify native control.

## Migration Plan

The hands-free information tools use fixed HTTPS provider endpoints and bounded
structured requests. They inherit administrator-owned network-tool policy,
profile selection, connection failure handling and the service's execution
location. Forecast periods resolve in the place's timezone. Quotes return
original trading dates and confirmed previous closes. Provider result text
and credentials cannot become navigation authority. A returned public source
URL is a candidate for ordinary managed-browser navigation and observation.

1. Add profile and job-origin schemas with reversible/additive migrations and disposable upgrade fixtures. Existing jobs and conversations remain valid without profile or origin fields.
2. Land effects/intent/discovery corrections and shared contracts before changing the default navigation. Add feature negotiation so mismatched clients give a useful message.
3. Introduce profile management and linked tool-enabled turns behind one coherent service capability. Avoid exposing a partially functional profile picker against an older server.
4. Switch the current Agents entry to profiles and retain stable work-inspector routes. Preserve drafts and saved selections by actor/workspace; do not reinterpret legacy templates or silently expand grants.
5. Run the specified suites and record real model, UI and available platform evidence in `docs/advanced/product-reliability-plan.md`. Do not mark dependent native qualification complete here.
6. Deployment is a separately authorized operation: back up affected stores, build verified current UI assets, replace the existing container with one running service and update matching desktop assets if required. Verify image/build identity, health and a read-only profile/conversation smoke check.

Rollback disables new admissions while retaining canonical work and data. A previous binary must refuse or safely ignore unsupported records, not delete them. If its schema compatibility cannot be established, restore the pre-deployment backup only after confirming no newer user work would be discarded; otherwise retain the current data and fix forward. Active or uncertain jobs are never automatically resumed during either direction of migration.

### Access from the input area

On a matching packaged Windows desktop, activating the input's access control opens a locally packaged policy card. The same card handles an existing Full grant and the first grant. The user chooses Full on that local surface. The main process binds the choice to the service, account and workspace and hands a single-use receipt to its own native worker. The worker checks its launching desktop and identity before retaining permission. The workspace renderer can request review and show the result. An occupied controller keeps its work. A first-use request stays closed until the operator reviews it. Transport acknowledgements remain queryable as execution records. The conversation presents the worker's real result once.

The card uses the composer's typography, selection mark, policy descriptions and Settings entry. The closed control reflects the current policy and device status. Revoking a grant retires its owner. A later Full selection goes through a fresh review and can be cancelled. Screenshots for this path identify which component produced them.

Chat and Talk expose the same access choices. The saved conversation records the requested policy. The local host owns active authorizations for the device, selected folder and browser origins. The control describes which authorizations apply and obtains a local decision when a new scope needs one. Each task keeps its own identity and each operation keeps its ordinary verification. After Stop, a scope change or a lost acknowledgement, the host rechecks authority before another action. A source link, spoken answer or historical consent event cannot confer new access.
