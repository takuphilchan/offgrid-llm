# Design

Immediate ordinary follow-ups must not race a delayed incorporation update after
the completed reply is already visible. For an ordinary answer without focused
work, commit `answered` incorporation in the same transaction as the completed
reply. Focused work, corrections, questions and new-work decisions retain their
existing explicit reducer and authority checks. The renderer also treats omitted
empty profile defaults as equivalent, avoiding a redundant configuration command
before every message; real conflicts still fail rather than silently replaying.

## Context

See proposal.md and the preceding audit. The root installer bypasses archive verification and stops name-matched processes. Desktop's afterPack checks are stronger than archive installation checks. CLI speech/UI layouts differ from discovery defaults; first inference can provision an engine implicitly. Existing onboarding already tracks first replies and must be extended rather than replaced. The inference-provider-runtimes change owns provider adapters; this change owns distribution preparation and first-use visibility only.

## Goals / Non-Goals

Deliver the requested safe installation and first-response workflow on this Windows machine, with reproducible tests and truthful release/platform status. Preserve workspace roots, external-service ownership, auth and IPC. The subsequent user instruction authorizes commits and publication through the maintained release gates. No credential invention, security bypass or claim of unperformed OS qualification.

## Decisions

- Offline GGUF imports reuse the registry's private staging and no-replace
  publication, validating expected hashes before activation. Identical retries
  may be skipped; conflicting files and bulk failures remain errors. Importing
  weights does not restart inference or select a model. Media preparation accepts
  explicit prepared payloads and content only, verifies required runtime/model
  identities, copies to a fresh destination and writes its inventory last.
  No copy of a personal workspace, generated overwrite installer, network fetch
  or fabricated ready-for-all-languages claim is permitted.

- Verify a uniquely named archive against its release manifest before extraction. Keep root and streamed entry points self-contained, fail closed, and refuse replacement while active processes exist. Never infer permission to terminate an unrelated service.
- Retain complete app-local runtime layouts and extend discovery using executable-relative paths, not the current directory. Preserve explicitly configured paths and legacy workspace runtime resolution.
- Reuse the pinned inference runtime manager behind a preparation/readiness API with bounded downloads, state/progress and cancellation. Reuse existing onboarding first-reply tracking. CPU/GPU suitability and runtime availability remain distinct.
- Release trust verification checks actual packaged files; unsigned preview builds are explicitly labelled and release trust checks must not pass without real evidence. Signing credentials are an external prerequisite.
- The user's later release-without-credentials instruction authorizes a manual
  unsigned-preview channel. Native trust inspection still runs and records
  failure to establish publisher trust; it is not converted into a passing
  signed-release check. Publish as a prerelease without stable alias promotion,
  retain source/channel markers, reject cross-channel asset reuse, and require
  all normal source, payload and container checks. Future signed publication
  remains separate qualification with a new release version.
- On 2026-11-12, the user explicitly requested that the published 0.4.30 become
  GitHub's Latest release. This authorizes clearing its GitHub prerelease flag
  and selecting it as latest, while retaining the unsigned-preview disclosure,
  source/channel identity and actual trust reports. It does not authorize
  changing Docker aliases or weakening future signed-release checks.
  The user's subsequent naming request selects the clean title `OffGrid v0.4.30`;
  signing limitations remain in the release notes and trust reports.
- Build a distinguishable preview from the current workspace after project checks, test installation with disposable identity/data, then upgrade the identified user installation. Back up application metadata/config and verify workspace preservation; do not move or erase model stores.

## Risks / Trade-offs

### Responsiveness corrections

Use isolated copies and existing model bytes to measure the actual CPU runtime.
Keep prompt counting and generation projections identical. Avoid unnecessary
hidden reasoning and irrelevant foreground instructions; never remove live
authority checks or expose partial tool arguments to reduce latency. Automatic
voice must settle each utterance, recover from empty recognition and bound hung
work; preserve explicit profile selection and session cancellation. Discover
model-specific projectors without guessing a generic or different-size companion
and keep invalid verified receipts fail-closed. Report actual timings and hardware;
CPU thread restrictions are a stress test, not proof of an older laptop's speed.

The pinned Whisper runtime repeats its first encoder pass during automatic
language detection. An opt-in child-local patch may reuse only that same request's
first zero-offset encoder result with unchanged default audio context. Keep
language detection, decoding/beam settings, callbacks, cancellation, later windows
and explicit-language behavior. Pin the exact upstream source and patch identity;
build a separate candidate and compare real transcripts/timings with reuse off/on
before packaging. Existing unpatched runtime packs remain readable.

For the Windows AVX2 starter profile, include the digest-pinned OpenBLAS backend
only after baseline/candidate recognition comparisons. Keep the same model,
language detector, audio context and decoder settings; restrict BLAS threads to
Whisper's detected budget. Bundle its dependency and license, record its identity,
and keep baseline desktop builds and caches separate. A faster synthetic-language
comparison does not qualify native-speaker accuracy.

The reconnected FAT32 kit exposed lazy Windows file-ID lookup during workspace
backup. Observe metadata through the already-confined root before opening the
reader, retaining identity checks before and after reading. Verify an explicit
fresh-directory removable-volume fixture and matching-metadata replacement
rejection before transferring real workspace data.

Honor the dedicated startup model-prewarm setting independently of fast-switch
mode. Portable mode explicitly disables speculative reads; overriding that flag
adds removable-media I/O during startup. Preserve normal enabled behavior and
verify the four setting combinations without launching model workers.

For the user's startup-loading follow-up, a capability-gated desktop Chat view
prepares its selected local GGUF through a bounded authenticated request. Reuse
the shared inference scheduler, lifecycle and memory admission; require local
runtime acquisition only. Do not select a different model, load the whole kit,
generate a synthetic conversation, execute tools, or claim speech is preloaded.
Keep navigation and draft editing available, show preparation near the composer,
and hold new submission/Talk until it settles. Abort obsolete observers when
selection, actor or workspace changes; failure offers explicit retry and does
not erase drafts. Readiness means the selected runtime is loaded at that moment,
not a guarantee that every future prompt meets the latency target. Measure the
preparation interval and first real response separately.

The first measured reply still evaluated 602 tokens after loading. The user's
follow-up authorizes pre-evaluating the default foreground prefix during startup.
Build it from the same foreground instructions and runtime tool schemas, apply
the actual model template without an assistant generation suffix, then evaluate
it through the admitted local engine with at most one discarded probe token. Never create a
run, save fake messages, invoke tools, or cache a manufactured answer. Report
whether prefix evaluation completed; failures remain retryable. Custom profile
instructions, history, attachments and a replaced/evicted runtime can require
additional processing. Verify real first-message cache reuse, not just HTTP
success, and retain separate startup and first-visible-answer measurements.

For the approved long-startup presentation, keep the existing local startup
surface through the initial selected-model preparation. The user may explicitly
reveal the workspace while warm-up continues; subsequent navigation, model changes
and background work must never reopen the entrance. Keep the native and renderer
brand geometry/palette aligned, use inexpensive opacity/transform animation with
reduced-motion fallbacks, and reserve message/action space to prevent layout jumps.
Messages reflect service connection, workspace loading and model preparation;
never invent percentages or claim every bundled model/speech engine is ready.
Failures stop animation, expose retry and allow entry into the usable workspace.
Readiness fades into the already laid-out workspace without an artificial dwell.
Retain authentication, IPC, workspace, draft and model-selection boundaries.

The optional startup game is tic-tac-toe against a deterministic local opponent. Nine native buttons use the active workspace palette. A bounded sequence of up to five user moves carries a round from the desktop loading document into the workspace entrance. Playing requires no timer, graphics assets, audio, inference or network access. Recovery, early entry and automatic entry take precedence over the game.

### Sustained USB use on constrained laptops

The user confirmed direct USB use on a Surface Pro 6; RAM remains unspecified,
so use an 8 GB planning baseline without hard-coding a hardware identity. The
route component must not own the entire preparation lifetime. Retain bounded
workspace/selection-scoped readiness across navigation, fence obsolete account,
workspace and selection results, and retry failures explicitly. Server warm-up
must be idempotent for a healthy resident generation and compatible prefix;
do not overwrite a useful live conversation cache whenever Chat remounts.
Runtime replacement, context growth and changed instructions invalidate reuse.

CLI model choices must use positive chat capability admission consistently with
the renderer, including llm/vlm models and explicit readiness, without treating
embeddings or speech packages as conversational models. Preserve service URL,
authentication and portable workspace identity; do not fall back to installed
PC state just because discovery is empty.

Show one stable reply through streaming and persistence. Remove the routine
provisional badge/placeholder from ordinary chat while retaining meaningful
truncation, failure and source-revocation behavior. Inspect polling, rendering,
scrolling and navigation costs, particularly while voice levels update. Auto
voice must settle each capture and synthesis handoff once, keep Stop responsive,
and avoid repeated native initialization/USB reads where bounded ownership and
memory permit. Any retained worker must be request-correlated, cancellable,
reaped on shutdown and released on idle or pressure; never change recognition
language or accuracy settings solely to meet a timing claim.

Select a small multilingual embedding model from reviewed primary documentation,
pin its weights and licence, and use the existing supported embedding runtime.
Model-specific pooling, normalization and query/document prefixes must be
correct. Include it in the portable inventory and make offline Knowledge usable
without replacing an existing index identity or silently reindexing user data.
Measure real ingest/retrieval together with chat and speech resource ownership.

Keep the catalogue recommendation at the trailing edge of its heading without
covering or displacing the title. Audit light/dark, RTL, narrow and Surface-like
layouts, increased text size, focus, reduced motion, transcript transitions and
real voice lifecycle failures. Distinguish deterministic regression coverage,
constrained-host stress measurements and actual Surface measurements. Retain all
missed latency targets in the evidence. The next kit must retain only current
runtime/model assets, guidance, licences and its workspace; rollback stays on PC.

- Live unrelated UI edits: inspect diffs before touching overlapping files; use focused patches and test the actual final build.
- Installation interrupts the owned desktop: inspect current processes, finish or safely close the app, preserve independent services and verify startup afterward.
- No cross-platform host or signing identity: record incomplete qualification explicitly and continue all independent implementation work.
- Large models/downloads: use an existing suitable model for local response verification and expose download costs before optional provisioning.

## Migration Plan

### Portable starter kits

- An explicit versioned marker next to the kit inventory opts a packaged desktop
  into portable mode. Resolve all paths from the actual executable, never a saved
  drive letter or the working directory. Keep immutable application/model payload
  separate from a writable `workspace` directory; no personal state in masters.
- Prearrange verified Whisper/Piper packages under the existing `.packages`
  model-store layout and keep GGUFs directly discoverable. Select the smaller chat
  and recognition models and English voice initially; preserve explicit changes.
- Portable mode owns a separate loopback service and profile, never attaches to an
  installed service or inherits unrelated configuration. Preserve authentication
  and native action consent; computer/folder permissions remain host scoped.
- Persist user-facing preferences on the USB independently of changing service
  ports. Do not transport browser authentication cookies or machine-bound grants.
  Session/model data remains in the USB workspace. Closing the portable window
  quits its workers instead of hiding them in a tray.
- Install on this PC uses native destination selection and a fresh destination.
  Quiesce owned workers and drain the service before copying writable data. Copy
  application, models, documents and portable workspace with complete readback;
  publish a completion receipt last. Preserve the USB and refuse overwrite,
  linked paths, insufficient space and incomplete or changed source data.
  The resulting copy runs independently using the same relative layout.
- Keep normal distribution-kit output compatible. Portable-kit inventory covers
  shipped payload; mutable workspace state is explicitly outside that inventory.
  A small Windows launcher opens the app without a console or shell commands.
- Verify actual FAT32 media behavior, restart and changed-root behavior using
  isolated kit state. Hardware/OS qualification and native-speaker quality remain
  separate from packaging and local functional checks.
- The selected Qwen3.5 template accepts one leading system message. Its local
  HTTP transport combines system text in original order before counting and
  generation, preserving user/tool roles and durable history. Other models
  retain their current projection. Dynamic system context can invalidate more
  of the model's prefix cache; template compatibility takes precedence here.

Keep application identity and data paths. Preserve prior installer and build metadata for rollback; do not call binary replacement a data-schema rollback. New distribution identity must be visible alongside revision. Update manual upgrade guidance and maintain an evidence record with unrun gates.
