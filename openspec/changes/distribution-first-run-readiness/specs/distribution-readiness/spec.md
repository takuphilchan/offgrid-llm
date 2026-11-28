## Purpose

Ensure users can identify a supported distribution, install complete runtimes and verify a first local response without confusing packaging success with workflow readiness.

## ADDED Requirements

### Requirement: Sustained portable workflows remain ready and coherent
The portable workspace SHALL reuse healthy selected-model preparation across
navigation, provide consistent CLI and desktop model discovery, and present
streaming replies without duplicate or empty transient messages. Preparation
reuse SHALL remain scoped to the current workspace, authorization and runtime.

#### Scenario: Return to Chat without changing the model
- **WHEN** the user navigates away during or after preparation and returns to the same workspace and selection
- **THEN** healthy preparation is reused without restarting model loading or repeating the shared prefix evaluation
- **AND** a changed, evicted or dead runtime is revalidated and failure remains recoverable

#### Scenario: CLI uses the portable model catalogue
- **WHEN** CLI chat or agent setup reads installed llm/vlm models with chat capability
- **THEN** those usable models are offered consistently with the desktop
- **AND** speech, embedding, explicitly unavailable and unknown model kinds are excluded without switching workspaces

#### Scenario: First CLI agent reply after preparation
- **WHEN** a recipient opens a fresh terminal conversation with an accessible local agent profile
- **THEN** the prompt accepts typing while the service prepares the selected revision's initial instructions and tool schemas
- **AND** the first real input independently resolves current permissions, resources and input-dependent tools
- **AND** verification measures the preparation wait and the first visible correct answer after preparation separately

#### Scenario: A live answer becomes durable
- **WHEN** a streamed answer completes and the saved conversation refreshes
- **THEN** one continuous answer remains visible, without a routine provisional badge, duplicate message or blank flash
- **AND** genuine failures, truncation and revoked content are not hidden

### Requirement: USB voice and Knowledge are verified end to end
The kit SHALL include verified offline embedding prerequisites, avoid redundant
speech initialization and settle automatic capture, transcription, response and
playback transitions with bounded ownership and cancellation. Performance claims
SHALL be tied to actual hardware and measured complete workflows.

#### Scenario: Repeated automatic voice turns
- **WHEN** multiple real utterances are processed with automatic language recognition on the USB kit
- **THEN** each transcript and reply is delivered once, playback settles before rearming, and Stop cancels owned pending work without a stuck state
- **AND** capture, transcription, first text, first audio and completion delays are recorded with recognition settings unchanged

#### Scenario: Offline document retrieval
- **WHEN** a recipient imports a supported document and queries Knowledge without internet
- **THEN** the bundled multilingual embedding model produces an index and meaningful retrieval through the shipped runtime
- **AND** incompatible existing index identities remain protected and the chat model is never mistaken for an embedding model

#### Scenario: Catalogue and chat on a constrained screen
- **WHEN** the user navigates chat, voice, Knowledge and the model catalogue at narrow or Surface-like dimensions, including RTL or larger text
- **THEN** recommendation labels, controls and text do not overlap or clip, keyboard focus remains usable and transitions do not reset active work
- **AND** real workflow regressions and constrained-device timing misses remain visible in the evidence

### Requirement: Desktop prepares the selected local model before conversation
Desktop Chat SHALL start bounded preparation of its selected installed local
model when the service supports it. Preparation SHALL retain authentication,
shared resource admission, explicit selection and offline-only runtime access.

#### Scenario: Cold application launch
- **WHEN** desktop Chat opens with an available local model selected
- **THEN** it starts loading that model before a message is submitted, shows preparation while keeping drafts and navigation usable, and enables a new conversation after preparation settles
- **AND** it does not download runtimes or models, create a synthetic conversation, or load unrelated models

#### Scenario: Selection changes or preparation fails
- **WHEN** preparation becomes obsolete or fails
- **THEN** stale results cannot mark a different selection ready, cancellation is propagated, drafts are preserved, and a failure provides an explicit retry
- **AND** startup time and first-response time are reported separately without claiming that loading eliminates prompt-processing latency

#### Scenario: First message after startup warm-up
- **WHEN** the local runtime supports prompt-prefix evaluation
- **THEN** preparation evaluates the shared default foreground instructions and tool descriptions with at most one discarded probe token before reporting prefix readiness
- **AND** it creates no conversation or run, invokes no tools, and preserves the real request's current authorization and schemas
- **AND** verification measures an unseen first message, confirms prefix reuse and reports any remaining latency rather than treating loading alone as complete warm-up

### Requirement: Responsive and recoverable starter conversation
The shared local conversation path SHALL avoid unnecessary hidden reasoning and
irrelevant prompt overhead, preserve counting/generation consistency and stream
visible answer text promptly. Measurements SHALL distinguish cold and warm runs,
first visible text and total completion; a three-second target MUST NOT be claimed
for hardware or workloads that were not measured.

#### Scenario: Long desktop startup presentation
- **WHEN** the initial selected model is still preparing
- **THEN** the branded startup screen remains visible with truthful preparation messaging, smooth low-cost animation and an explicit option to open the workspace while preparation continues
- **AND** ready transitions reveal the already prepared workspace without an artificial delay, failures expose retry/recovery, and reduced-motion, keyboard and translated layouts remain usable
- **AND** once the workspace is revealed, later selections and navigation do not reopen the startup screen

#### Scenario: Short conversation on a constrained CPU
- **WHEN** the bundled smaller chat model answers a short ordinary turn
- **THEN** unnecessary reasoning and workflow prompt overhead are avoided without weakening tool authority or dropping user context
- **AND** cold/warm first-answer and completion timings are recorded

#### Scenario: An optional activity during preparation
- **WHEN** the user selects a square with a keyboard, pointer or touch during startup
- **THEN** the laptop replies with a legal move, the board announces a win, loss or draw, and the round can be replayed
- **AND** the same round and workspace palette continue across native-to-workspace handoff
- **AND** play uses no inference, audio, network request or idle redraw, and readiness or early entry closes the entrance independently of play

#### Scenario: Automatic capture returns empty or fails
- **WHEN** an Auto voice utterance has no recognized text or transcription fails or stalls
- **THEN** the capture settles and returns to listening or an actionable recoverable error, with Stop still available and no stale transcript submission

#### Scenario: Bundled image companion
- **WHEN** an image is submitted to a bundled model with its matching projector
- **THEN** that model's companion is discovered and used
- **AND** a different-size, missing or invalid receipt-bound companion is not substituted

### Requirement: Ready-to-use portable starter kit
An explicitly marked Windows USB kit SHALL run its bundled desktop, inference and
speech models without manual copying/import or network downloads. Chats and
settings SHALL be stored on the kit. Ordinary installed desktop behavior SHALL
remain unchanged. The portable session SHALL never silently attach to another
workspace or inherit computer/folder permissions from another host.

#### Scenario: First offline launch
- **WHEN** the recipient opens the top-level launcher on a supported Windows PC
- **THEN** chat and speech models are available with usable starter defaults
- **AND** application and model files are used from the kit without a PC install

#### Scenario: Relaunch at a different drive letter
- **WHEN** a used kit is reopened at a different absolute path or on another PC
- **THEN** its conversations and user preferences remain available
- **AND** paths resolve against the current kit and host control requires fresh authority

#### Scenario: Another OffGrid service is already running
- **WHEN** the kit is launched alongside an installed OffGrid workspace
- **THEN** the kit starts only its own separate service and preserves installed data

#### Scenario: Close or unavailable media
- **WHEN** the portable window is closed or the drive becomes unavailable
- **THEN** owned work is stopped or a stop/storage failure is clearly reported
- **AND** the application never silently falls back to the PC workspace

### Requirement: Optional verified PC copy
The portable app SHALL offer Install on this PC using native folder selection,
owned-service quiescence, a fresh destination and complete copy verification.
It SHALL preserve the source USB and refuse to overwrite an existing workspace.

#### Scenario: Continue without the USB
- **WHEN** a recipient completes Install on this PC and closes the USB instance
- **THEN** the copied launcher works without the USB and retains chat/settings

#### Scenario: Failed or conflicting installation
- **WHEN** the destination exists, storage runs out, copying is interrupted, or a digest differs
- **THEN** no successful completion is reported and existing source/destination data is preserved

### Requirement: Offline imports preserve existing work
Offline import SHALL verify expected digests before publication, preserve existing
conflicting files and unrelated staging, and surface malformed manifests and bulk
failures. Model import MUST NOT restart inference or silently select a model.

#### Scenario: Conflicting update or corrupt media
- **WHEN** a USB model conflicts with installed bytes or its manifest is corrupt
- **THEN** the prior model remains unchanged and the operation reports failure

#### Scenario: Repeated successful import
- **WHEN** the same verified model is imported again
- **THEN** the identical file may be skipped without replacement or inference restart

### Requirement: Offline kits contain verified prerequisites
The starter-kit builder SHALL require explicit complete local application and
runtime inputs plus verified model content, refuse existing output destinations,
and inventory all copied files. Incomplete packages MUST NOT claim offline readiness.

#### Scenario: Incomplete payload or damaged copy
- **WHEN** a required runtime is missing or a copied artifact differs from its digest
- **THEN** kit preparation fails without replacing a previous kit or installed workspace

### Requirement: Immediate conversation transitions preserve valid input
Ordinary answer settlement SHALL commit before exposing its completed reply, preserve focused-work authority checks, and avoid redundant configuration writes. Conversation reads SHALL remain coherent across concurrent settlement.

#### Scenario: Immediate ordinary follow-up
- **WHEN** an ordinary answer without focused work completes and the user immediately sends another message
- **THEN** answer incorporation is already committed with that reply, no delayed bookkeeping update invalidates the next input, and omitted empty profile defaults do not cause another configuration write
- **AND** decisions affecting focused work still require their existing current-access checks and explicit incorporation

#### Scenario: A read overlaps settlement
- **WHEN** assembling a saved conversation overlaps a revision change
- **THEN** the service retries that read at most twice with the normal actor and source checks, and never returns a mixed snapshot or retries an access-denied result

### Requirement: Resident speech uses a complete portable runtime
Resident speech workers SHALL have a verified dependency closure and receive supported capture audio, with bounded memory and process lifetime.

#### Scenario: Portable native voice dependencies
- **WHEN** a Windows kit contains the resident speech worker
- **THEN** its manifest binds the worker source and the complete app-local PE dependency closure, including required Microsoft C++ runtime DLLs
- **AND** continuous browser capture emits 16 kHz mono PCM16 audio that reaches the resident worker, with model memory bounded by idle and pressure handling

### Requirement: Installed payloads are discoverable
Supported installations SHALL retain and resolve their packaged UI, speech, inference and execution runtimes independently of the launch directory, while respecting explicit configuration and preserving user data.

#### Scenario: Clean CLI launch
- **WHEN** a complete CLI package is installed and launched from another directory
- **THEN** packaged runtime/UI discovery succeeds without manual copying or global environment changes

### Requirement: Setup reports actual inference readiness
Setup SHALL expose inference runtime availability, CPU/GPU mode, download requirements and progress/failure before declaring readiness. A model download alone SHALL NOT complete first-answer setup.

#### Scenario: Missing runtime
- **WHEN** a user selects a model without a suitable inference runtime
- **THEN** setup offers explicit bounded runtime preparation with progress and recoverable failures

#### Scenario: First response
- **WHEN** an actual model response succeeds
- **THEN** first-answer setup can complete for that workspace

### Requirement: Artifact trust and identity are explicit
Release checks SHALL verify actual artifact signing/notarization when claiming trusted publication. Local previews SHALL have distinguishable build identity and truthful trust status.

#### Scenario: Unsigned preview
- **WHEN** no signing identity is available
- **THEN** a local build is labelled as a preview and is not reported as publisher-signed or release-qualified

#### Scenario: Explicit public unsigned preview
- **WHEN** the maintainer explicitly selects unsigned-preview publication
- **THEN** release notes disclose unsigned and unnotarized status, actual native
  trust reports accompany the assets, the release is marked prerelease, stable
  aliases are not promoted, and exact-source CI and payload checks still pass
- **AND** the default signed channel continues to reject untrusted artifacts

#### Scenario: Explicit promotion of the published unsigned release
- **WHEN** the maintainer subsequently requests that 0.4.30 be GitHub's Latest
  release with the title `OffGrid v0.4.30`
- **THEN** its GitHub prerelease flag is cleared and Latest selects 0.4.30,
  while unsigned/unnotarized disclosures, source/channel markers, trust reports,
  release assets and Git tag identity are preserved
- **AND** Docker stable aliases and future signed-release enforcement remain unchanged

### Requirement: Supported downloads have accurate requirements
Download guidance SHALL lead with desktop choices and distinguish hardware instructions, platform limitations, offline prerequisites and manual upgrades.

#### Scenario: Unsupported hardware
- **WHEN** hardware cannot run a selected archive
- **THEN** installation refuses or guides to a supported distribution rather than claiming universal CPU compatibility

### Requirement: Installed upgrade is verified
The requested Windows upgrade SHALL preserve existing workspace data, identify the installed build, and verify startup and an actual model response. Native tests SHALL use isolated data before production upgrade.

#### Scenario: Updated application
- **WHEN** the new app is installed
- **THEN** its build identity and working response are observed and existing workspace state remains available
