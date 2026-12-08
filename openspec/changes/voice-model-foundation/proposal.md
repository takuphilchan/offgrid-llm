# Proposal

## Why

The approved OffGrid Voice program needs interchangeable local speech models
that people can find and download as easily as language and embedding models.
The implemented import-only foundation puts package assembly on users; it is not
the intended model-management experience and does not complete this change.

## What Changes

- Preserve the implemented versioned manifests, atomic local import, verification,
  leases, guarded removal, and positive chat-model selection boundaries.
- Make Hugging Face discovery and curated downloads the primary speech acquisition
  path inside the existing Models page. Add Language, Embeddings, Speech recognition,
  and Speech generation filters; move folder import into advanced/offline controls.
- Resolve supported Whisper, Piper, streaming Zipformer, Kokoro, and reviewed
  Qwen3-ASR/Qwen3-TTS layouts into
  complete packages automatically. Users select a model/variant, not individual
  dependencies or a handwritten manifest. Unsupported layouts explain the reason.
- Extend the shared model/download services for pinned multi-artifact transfers,
  aggregate progress, cancellation, explicit resume, restart recovery, atomic
  activation, repair, and safe removal. Do not introduce a second speech downloader.
- Add typed v2 catalog, resolution, and durable operation contracts used by the
  shared renderer and service-backed clients. Retain existing model IDs and v1
  language/embedding behavior, including partial-download recovery.
- Explain total download/staging space, source, license, and runtime requirements
  before starting. Distinguish installed, integrity checked, runtime compatible,
  smoke-tested, and workflow-qualified states; downloading does not enable voice.
- Record actual tests in the existing reliability plan. Reopen this change's
  implementation status rather than treating import-only evidence as completion.

## User-visible acceptance

### Natural interactive voice extension (2026-11-22)

The user explicitly requires natural conversation with speech interruption, as
well as spoken corrections during an active response or agent job. This extends
the alternating listen/respond stage below; it does not waive local operation,
consent, canonical work ownership or qualification. One owned capture session
must support barge-in with echo rejection, immediate playback interruption,
natural pause handling and truthful played-versus-generated context. Spoken
steering uses the same durable input/Stop paths as text. Tasks 14.1–14.6 own this
remaining work; current half-duplex Talk is not acceptance evidence for it.

### Approved Talk-mode extension (2026-11-03)

- Dictation detects a spoken utterance followed by a pause, stops capture and
  leaves the transcription editable in the current draft. Manual Stop remains.
- A separately started Talk session transcribes each completed utterance, sends
  it once, speaks a committed reply and then listens for the next turn. Stop and
  a visible Speak again action interrupt capture, generation or playback.
- A failed or uncertain turn pauses Talk with the draft intact; no background
  retry, hidden microphone permission, echo-triggered send or model change.
- Verify capture cleanup, silence fallback, Stop during every phase and no replay
  in isolated browser tests. Physical microphone quality remains unqualified.

- A user can find a supported speech model through Models, review its variant,
  complete download size, license, and readiness, then choose Download without
  leaving OffGrid, collecting local files, or using a terminal.
- Every required artifact is obtained from pinned sources and checked. Partial,
  corrupt, or incompatible packages never appear as usable models. Navigation or
  refresh does not lose a download; interruption has a working recovery action.
- Installed speech models appear under their correct categories with Verify,
  Repair, and Delete, not in chat selectors. Existing language/embedding search,
  installs, selections, and recovery continue working.
- A missing speech runtime is explained before download and after installation.
  The UI never labels a package ready for dictation/Talk merely because it exists.

## Boundaries and subsequent stages

The original acquisition stage did not include runtime pack
installation, real ASR/TTS execution, dictation/read-aloud, Talk, agent voice,
recording/Knowledge workflows, or language/hardware qualification. Those remain
required, ordered stages of the approved Voice program, not waived requirements.
The authorized Talk extension above adds Chat interaction on top of the later
speech-runtime work; it does not waive acquisition or qualification gates.
Offline pack distribution and legacy speech-runtime migration also remain in that
program; compatible local-folder import is retained here as an advanced fallback.

Development tests use isolated state and synthetic HTTP fixtures. Real model
downloads require explicit approval and isolated storage. This revision authorizes
no microphone capture, installed-data mutation, deployment, commit, or publication.

## Capabilities

### Authorized correction to the original acquisition-only boundary

On 2026-10-05 the user additionally requested repair of response speech, correct
routing of non-Qwen speech models, and reduced playback delay. The bounded
corrective implementation in design/tasks section 9 addresses those existing
paths: architecture selection, leases, worker protocol/cancellation, readable
runtime errors, page media policy, and bounded read-aloud playback. It does not
waive the broader runtime-pack, sherpa, Talk, or real-model qualification gates.
The user subsequently authorized necessary compatible-model downloads and speech
during response streaming. Section 10 covers explicit playback opt-in, bounded
incremental speech and interruption, without replaying restored turns. Microphone
capture and voice cloning remain excluded. Deployment remains separately
authorized, never implied by specs.

### New Capabilities

- `model-packages`: Discovery, pinned acquisition, integrity-checked installation,
  recovery, and lifecycle of typed multi-artifact models through shared model
  management, with compatibility and lease-aware deletion.

### Modified Capabilities

None; this repository has no pre-existing OpenSpec capability artifacts.

## Impact

### Starter-kit corrections (authorized 2026-11-24)

The user requested code fixes for the speech/runtime gaps found while planning
ten 64 GB offline kits. Correct Qwen language handling and implement the missing
Kokoro execution path through the supervised local worker. Preserve explicit
model/voice selection, package leases, offline loading and cancellation. A runtime
module or passing fixture is not African-language, naturalness or hardware
qualification. Omnilingual ASR's Windows runtime and broader language qualification
remain explicit prerequisites, not silently enabled fallback paths.

### Native desktop speech setup (authorized 2026-11-03)

Extend the earlier runtime correction to package pinned Whisper/Piper executables
and their dependencies with native desktop builds. Discover these application-owned
runtimes without requiring PATH edits or Linux. Keep model weights separate and
explain missing recognition/voice models in the shared UI. Preserve explicit model
selections and installed data; recover existing assets before requesting any new
model download. Verify known-recording transcription, generated audio and browser
playback/cancellation in isolated state. This supersedes the runtime-pack exclusion
above only for this bounded Whisper/Piper increment, not all speech architectures.

Model registry and package service, Hugging Face discovery, shared download state
and recovery, API/client contracts, React Models and selectors, CLI/Python clients,
regression tests, and maintained discovery/model/API/reliability documentation.
Existing LLM and embedding files remain in place; download-state migration must
preserve originals and compatible API projections. No parallel model catalog,
conversation store, or voice-specific task history is introduced.

### Hands-free desktop milestone

The November 30 scope amendment requires Talk from the quick window with an explicitly selected agent profile, control of the local editor, live information through configured tools, and returning to the same document after research. Native identity and verified saves belong to `native-document-workflows`; online queries belong to `agent-conversation-workflows`. Qualify speech, focus and permissions separately on Windows, macOS, X11 and Wayland.
