# Tasks

## 9. Starter-kit responsiveness corrections (authorized 2026-11-26)

- [x] 9.20 Ship the optional, silent Signal Hunt dial during startup. Verified all supported palette/mode combinations, native-to-renderer continuity, touch and keyboard input, recovery, early entry, reduced motion and layout. The physical v7l run tuned to Dakar and opened the workspace after one model preparation.

- [x] 9.26 Replace the radio with optional tic-tac-toe, verify terminal states and native handoff, measure idle work and memory, and check entry on the physical kit.
- [x] 9.27 Audit the recipient records and volume, isolate diagnostic reads from model startup, verify quit cleanup under preference failure, and recheck the repaired USB payload and recipient workspace.

- [x] 9.28 Verify the expanded and compact navigation, Home file picker and Library entry, offline Installed Models, Library refresh and preview recovery, Activity history and hidden list reads, touch targets, and Settings focus and diagnostics in the packaged renderer. Record the desktop and narrow RTL journeys and run the updated kit from USB with the recipient workspace preserved.

### Proposed acceptance tests from the November 27 architecture review

- [ ] 9.31 Resolve offline model marks from the model identity across installed files, curated and third-party repositories, and open and closed model pickers. Check the six existing PC models, quantizations, derivatives with a different base architecture, unknown providers, light/dark themes and keyboard selection. Preserve exact model IDs and source provenance.
- [ ] 9.32 Exercise image recovery with a text model, with and without an installed compatible model. Keep attachments and prompt, and verify one real local image completion.
- [ ] 9.33 Verify Settings hierarchy and control layout across sections. Exercise first-send continuity and user-message copy, cancel and edit/resend without replacing the original turn or an unrelated composer draft.
- [ ] 9.34 Exercise accessible Library file selection and drop, setup with staged files, current collection and workspace defaults, explicit audience confirmation, and opening retained documents.
- [ ] 9.35 Reorganize secondary controls in Library, Models, Chat and agent views. Verify direct file selection in Installed and independent document format and scan settings in the Library. Verify desktop, narrow layout, keyboard access and read-only records.
- [ ] 9.36 Verify Library imports across refreshes, file drops on a populated list, offline setup with an existing search model, explicit audience review, indexing and reopening sources using a disposable workspace.

- [x] 9.37 Verify create, choose, import, move and reload across a private collection and Workspace from an empty Library. Constrain questions from a selected collection to its indexed documents.
- [ ] 9.38 Exercise configurable chat instructions and sampling, a short affirmative follow-up through the actual model, and unchanged agent profiles. Check model picker states and hover feedback in both themes.

- [x] 9.39 Verify the same Installed, Discover and Hub search structure across language, embedding and both speech categories. Check import review, counts, category switching, light and dark appearance and narrow layouts.

- [x] 9.40 Verify the centered icon-only Auto Voice stop control throughout recording, transcription and playback in both themes. Check keyboard operation, short windows and recovery if the microphone disconnects.

- [x] 9.41 Check the selected chat model against the live resident-model inventory after a switch, and verify indicator spacing with long names in English and Arabic.
- [x] 9.42 Keep New chat on its own navigation row, verify stationary actions while history scrolls, and check keyboard and touch access to the compact and expanded layouts. Keep the agent, folder and task mode together in the composer and allow detaching the agent from a draft.
- [x] 9.43 Verify keyboard navigation from Quick actions into a new draft, the selected-document handoff from Library, and the installed Windows renderer and desktop presentation assets.
- [x] 9.44 Open a short Chat welcome screen with recent conversations. Verify its starting position, keyboard access to actions, and the absence of a pane-sized focus ring. Exercise keyboard scrolling in a transcript, document and image focus, high-contrast focus, and the rounded navigation drawer below the native title bar in both reading directions.
- [x] 9.45 Fit the welcome screen to the room above the composer. Verify that three recent chats fit without scrolling at 768 × 526 and that shortcuts stay accessible in a shorter window. Exercise the shared startup game, visible loading status, reduced motion and recovery across the connection and model-preparation screens.

- [x] 9.46 Exercise the empty Library, real document ingestion and collection reassignment. Check the floating Talk window's native drag region and Stop button.
- [x] 9.47 Exercise reversible catalogue reviews, disk-space gating and focus return. Run native CLI Chat through model preparation, live output and a follow-up in ConPTY.
- [x] 9.48 Stage optional Hermes and OpenClaw Windows packs, configure test profiles and verify real local model replies using the shipped interpreters.
- [x] 9.49 Exercise the agent directory, profile selection, draft protection, direct Chat handoff and the Settings destinations in compact and wide windows. Verify Help and the native caption controls.
- [x] 9.50 Verify the first-party CLI uses its prepared context on the first visible response and preserves turn history. Record timings from the installed PC separately from the USB qualification.
- [x] 9.51 Exercise custom Chat instructions on successive real-model turns with and without a profile, removable agent and folder context, and an offline size estimate for a pinned text model. Check review dismissal, focus return and available-space reporting.
- [x] 9.52 Reproduce archiving work from a deleted chat using a copy of the installed workspace. Verify archive and restore, transactional rollback, access to shared storage, and that bulk retry continues the reviewed selection. Exercise the desktop navigation toggle across destinations and the compact drawer with keyboard and touch-size checks.
- [x] 9.53 Verify the first native window while service discovery is pending, a late startup snapshot, manual dictation with a silent device in both composers, and archive and restore over HTTP for retained tasks with deleted attachments.
- [x] 9.54 Check that Download accepts the first click during the free-space check, queues one transfer on success, and cancels that request if the review closes or the drive is full. Verify the service rejects an actual shortfall and installs both weights and projector through its download handler.
- [ ] 9.29 Review the local workspace revision before USB promotion. Exercise desktop and compact history, offline provider identity, deferred endpoint controls, Talk interruption and reduced motion. Compare transcription and end-of-speech to audible reply against the same saved recording and models. Record hardware, failures and remaining qualification gaps.

- [x] 9.30 Qualify the local Library, source reader, Settings and sidebar revision. Exercise an individual document handoff and a revoked source, compact category navigation, Settings search without unrelated service reads, and consistent modal and menu behavior across the renderer, terminal and isolated desktop prompts. Verify shared page gutters, primary and secondary action alignment at compact RTL width, and enabled and hover label contrast across the shipped palettes. Keep physical promotion under recipient review.

These open tests record the audit. The maintained production gates own release thresholds. A completed functional run and a qualified product profile are separate batch decisions.

- [ ] 9.21 On the physical 8 GB Surface and a 16 GB reference, run repeated offline cold/warm USB and internal-SSD journeys with identical model, power and context. Separate launch, admission, first useful text, final result, post-image/CLI prefix reuse and memory pressure. Record sample counts and p50/p95. Exercise the user's sub-three-second target for short ready-state chat across switches. Compare against the same fixture before promoting the master.
- [ ] 9.22 Trace the attached-report case through tool selection, each model call, source checks, progress persistence, history projection and first paint. Include distractor files, exact-format requests and missing answers. Verify stable citations, authorization, Stop and crash recovery alongside fewer unnecessary calls and reads. Keep client polling, locks, hashes and worker time distinguishable in evidence.
- [ ] 9.23 Measure typing-to-paint, scroll stability, focus, duplicate replies, state transitions and dropped frames in a long populated conversation. Cover reconnect, Stop, navigation, USB removal, full disk and retried PC install. Revalidate both desktop and CLI and establish zero lost acknowledged turns or duplicated actions.
- [ ] 9.24 Evaluate the real microphone-to-speaker loop per advertised speech language/profile with local speakers, inexpensive microphones, fan noise, proper names, numbers, interruptions and code-switching. Record transcript accuracy, usefulness and end-of-speech-to-first-audio distributions; refuse to advertise conversational speed where the target fails.
- [ ] 9.25 Run the existing pilot and document-quality gates with a first-time, offline source-to-answer journey. Use blinded raters, matched tasks and public or explicitly consented materials for any comparison to cloud assistants. Score citations, abstention and instruction following independently of exact keyword matches. Record usability and model-quality results separately for every supported claim.

### Completed USB and installer corrections

- [x] 9.18 Reproduce the November 27 PDF delivery and cold transcription failures, qualify the fixes with packaged models and record both successful answers and remaining latency on kit 2. The physical v7h USB returned the identifier from page 11 of a 12-page PDF and completed two consecutive Auto turns with real speech workers. PDF first-visible time was 92.89 seconds and voice reached first audio in 38.17 and 19.52 seconds.
- [x] 9.19 Correct the reported failure after selecting a PC install folder. Check space before pausing the USB service, show progress, preserve the source on failure, and verify an independent PC launch with retained conversation data. The packaged v7h Windows desktop recovered from a simulated picker error, installed 9.17 GB, restored a saved conversation and answered a new question after source detachment.

- [x] 9.17 Reproduce the reported image failure at Surface screenshot dimensions, fit image processing to the portable context and give actionable feedback when context really runs out. Exercise the bundled model, CLI preparation, stable chat/route presentation and accessible startup animation. Verify the updated kit, workspace and master.

9.17 implementation and PC master verification passed on `responsive-v7e-local`,
including a deliberately stalled preference write, a full-size image upload,
and a real CLI turn that reused 1,908 prepared agent tokens and evaluated 20
new tokens. After Windows repair, kit 2 passed full payload readback, direct USB
workflows, and comparison of all 204 recipient workspace files with the fresh
backup. Its manifest matches the starter master. See the November 27 USB results
in `docs/quality/evidence/starter-responsiveness-2026-11-26.md`.

- [x] 9.10 Correct route-owned warm-up and repeated prefix evaluation: retain scoped preparation across navigation, invalidate on actual runtime/selection changes, preserve cancellation and verify repeated navigation during/after real loading without redundant inference work.
- [x] 9.11 Align CLI chat/agent model discovery with positive desktop capabilities and portable service identity. Verify actual bundled-model listing/selection plus wrong-service, unavailable, embedding and speech exclusions.
- [x] 9.12 Stabilize streaming-to-saved chat presentation, remove routine provisional clutter and audit rendering/scroll/navigation churn without hiding true failures or revoked output. Run adversarial browser transition and canonical ownership regressions.
- [ ] 9.13 Correct and optimize Auto voice capture, recognition, reply and playback lifecycle, including repeated native initialization and USB reads where safe. Preserve model/language quality settings, cancellation and memory ownership; measure real repeated speech and failure recovery.
- [x] 9.14 Select, acquire and verify a supported small multilingual embedding model, correct any required embedding admission/prefix/packaging gaps, and verify real offline document ingestion, retrieval and chat coexistence without replacing existing user indexes.
- [x] 9.15 Audit and fix catalogue recommendation placement plus chat/voice/navigation layouts and transitions at Surface-like, narrow, RTL, enlarged-text and reduced-motion settings. Inspect rendered captures and record remaining usability findings.
- [x] 9.16 Run applicable Go, API/check/build, desktop, browser, kit and real packaged workflow checks; record timing stages and hardware limits without claiming unperformed Surface qualification. Update the connected kit and future master only after validation, preserving workspace and the clean drive layout.

9.13 is partially implemented and remains open for the requested responsiveness:
resident workers, 16 kHz capture, cancellation/recovery, sentence dispatch and
Windows dependency closure are implemented and verified. Both real USB Auto
turns completed. On kit 2 v7e, end-of-utterance to first audio was 24.56/5.52
seconds on the development host. The transcription requests took 20.48/2.01
seconds. Physical Surface and native-speaker/acoustic checks
remain unperformed. See `docs/quality/evidence/starter-responsiveness-2026-11-26.md`.

- [x] 9.9 Implement the user's selected startup experience: a consistent branded screen through selected-model preparation, an explicit Open workspace while preparing option, smooth low-cost animation and transition, truthful localized messaging, reduced-motion support and retry/recovery. Verify loading/skip/failure/ready transitions, visual layouts and the packaged USB build, then preserve workspace data while updating kit 2.
- [x] 9.8 Correct incomplete startup warm-up: prefill the shared default foreground instruction/tool prefix with at most one discarded probe token, report prefix preparation separately from loading, retain admission/cancellation and authority, and verify the first unseen user message benefits on the actual kit. Update kit 2 after validation with workspace preservation and payload readback.
- [x] 9.1 Measure existing real-model latency, correct avoidable reasoning/prompt/runtime overhead in the shared path and add consistency/authority regressions. Run affected inference/agents/server tests.
- [x] 9.2 Correct Auto voice capture settlement, stalled work recovery and explicit selection behavior. Verify deterministic browser capture/playback regressions without recording the user's microphone.
- [x] 9.3 Bind the bundled matching projectors safely and verify registry negative fixtures plus an isolated actual image request.
- [x] 9.4 Run applicable Go, web API/check/build and desktop checks, repeat real CPU chat/speech measurements with recorded hardware/settings, and document outcomes and remaining performance limits. Preserve the previous master and installed data.
- [x] 9.5 After the checks, update the reconnected kit 2 as requested on 2026-11-26. Preserve its workspace through the maintained backup/restore path and retain the previous kit; verify the copied payload and isolated real inference from USB before recording the result.
- [x] 9.6 Continue the user's requested further optimization: compare CPU encoder/runtime options without weakening recognition or source ownership, retain only measured improvements, and include them in the staged kit before activation. Correct the reproduced FAT32 backup identity failure required for safe workspace transfer.
- [x] 9.7 Move selected local-model loading into desktop Chat startup as requested on 2026-11-26. Show preparation and recoverable failure while preserving drafts/navigation, prepare only the selection through existing admission and memory limits, forbid downloads and synthetic conversations, fence cancellation/selection changes, and measure startup separately from the first reply. Verify API authorization, UI recovery and the actual USB build before activation.

## 8. Portable USB experience (authorized 2026-11-25)

- [x] 8.1 Add explicit portable detection, isolated owned startup, USB workspace/preferences, safe starter defaults and quit-on-close; verify desktop unit tests and audio default-selection tests.
- [x] 8.2 Add native Install on this PC with graceful service drain, exclusive destination, verified payload/workspace copy and recoverable failures; test conflict, corruption, linked paths and interrupted copy.
- [x] 8.3 Extend maintained kit assembly with a top-level Windows launcher and prepared model-store layout, preserving legacy kit mode; run builder tests and actual package verifiers, update user/developer guidance.
- [x] 8.4 Run applicable Go, desktop, web and package checks; build an explicitly identified local portable master and test offline chat/speech, preferences/history persistence after path relocation, installed-workspace isolation and independent PC copy in isolated state. Record unrun clean-machine/native-speaker checks.
- [x] 8.5 After portable-master checks pass, update plugged-in drive 2 with a fresh verified portable kit while preserving its existing kit until replacement verification. Record master and drive identities; drive 1 requires reconnection before update.

## 7. Starter-kit preparation corrections (authorized 2026-11-24)

- [x] 7.1 Fix USB import data loss, shared staging, malformed-manifest fallback and hidden bulk failures; remove implicit inference reload on import. Run model and CLI regressions including Windows publication and existing-data preservation.
- [x] 7.2 Replace incomplete USB assembly with explicit verified prepared-payload input, complete content inventory and fresh-destination publication; add corruption, missing-runtime, overwrite and readback tests and maintained kit instructions.
- [ ] 7.3 Qualify the selected actual master on a clean offline Windows machine and verify all ten physical drives after arrival. Synthetic packaging tests do not complete this task.

## 1. Installer integrity and ownership

- [x] 1.1 Fix root and legacy installer verification before extraction and process refusal; update guidance and run `bash scripts/maintenance/test-installer-entrypoints.sh` and `bash scripts/maintenance/test-executor-install.sh` with failure fixtures.
- [x] 1.2 Align desktop/archive helpers with full payload and process-safety rules; verify `node --test scripts/maintenance/desktop-installers.test.mjs` and generated archive fixture tests. Native Setup service/worker detection and inspection-failure handling passed native guard/refusal checks and the final installed upgrade, preserving the existing quit flow.

## 2. Complete runtime discovery

- [x] 2.1 Resolve bundled CLI UI/speech/inference/execution paths without global environment settings; add executable-relative discovery tests and run affected Go suites, update CLI setup guidance.

## 3. First-answer preparation

- [x] 3.1 Add bounded explicit runtime preparation/readiness with CPU/GPU status and download progress/recovery; verify Go API/manager tests and contract generation.
- [x] 3.2 Integrate preparation into existing onboarding, preserve first-response completion tracking and auth/workspace boundaries; verify web checks/build and isolated onboarding browser scenarios, update setup docs.

## 4. Release trust and truthful distribution

- [x] 4.1 Add actual artifact trust verification/status and local preview identity; test verifier success/failure fixtures and document signing credential requirements without claiming unsigned artifacts trusted.
- [x] 4.2 Correct CPU/platform/download/upgrade guidance and unsupported archive selection; run hardware-selection fixtures and documentation checks.
- [ ] 4.3 Verify final signed/notarized artifacts on supported release hosts with actual credentials; record evidence or unresolved external prerequisites.

## 5. Build and install

- [x] 5.1 Run applicable CI suites including Go, web contract/check/build, desktop and isolated package/installer checks; build the uniquely identified preview and record actual evidence. All 14 jobs passed for the exact 0.4.30 source in CI run 43164496473, attempt 2, including both Docker renderer contexts.
- [ ] 5.2 Identify installed app/workspace, preserve state, install the verified new Windows build, observe installed identity/startup and a real model reply; record evidence and rollback information. The initial preview passed; upgrade and verification from the final public artifact remain pending.
- [ ] 5.3 Audit all acceptance scenarios and cross-platform qualification against actual evidence; keep remaining external gates explicitly incomplete.

## 6. Authorized commit and release

- [x] Refresh the 0.5.0 downloads, USB instructions, release notes and all 18 interface assets. Reproduce the renderer and native terminal captures in isolated workspaces, check their hashes, and preserve the 0.4.33 captures.

- [x] 6.1 Review the final source changes and release identity, prepare accurate release notes, and create focused commits after the installed upgrade is verified; preserve unrelated work and record validation.
- [x] 6.2 Push the reviewed release source, require passing CI for its exact revision, publish through the maintained release workflow with actual trust checks, and verify the public assets, checksums and release identity. Release run 43181581522 passed; all 17 public asset byte digests and 16 manifest entries passed independent verification. The user subsequently authorized GitHub Latest promotion and the clean title, preserving unsigned disclosures and Docker aliases.
- [x] 6.3 Implement and verify the user-authorized unsigned-preview publication channel with explicit manual selection, truthful notes/reports, prerelease marking and no stable container alias promotion; retain signed-channel enforcement.
