# Distribution readiness implementation evidence

## November 28 · Windows starter workspace interaction review

The current-user PC installation serves renderer `4e4fca3d4e7b93449869409d7e2fa39a2d7b31c165b10b1686884747248aace3` on service `0.4.34-preview.20261128051212439.g04536b9e`. After the desktop reinstall, the final renderer-only update verified all 149 files against the built distribution before the directory swap. The normal desktop shortcut reopened the app and the live system endpoint returned the same renderer ID. The USB was read only. Windows reported a filesystem read error on its models manifest.

Verified the checksums of the Qwen3.5 2B weights and matching F16 projector against the internal kit master before adding them to the PC. The inventory then listed seven models, including the image-capable pair. Stateless local image requests correctly answered yellow in 1.4 seconds and blue in 90.8 seconds under concurrent build and test load. The first blue request returned an empty answer after 20 seconds. These measurements do not establish the three-second demo target.

The isolated interaction and transfer suite passed all 19 cases. It exercises a delayed first-send acknowledgement, editing with an unrelated draft, clipboard content, drop and upload consent, file staging during library setup, image recovery, Quick Window settings, attachment menu closure, and transfer resume and discard. The installed download screenshot was read from the running PC workspace. Its cancelled transfer retained 174.4 MB out of 4.7 GB. UI checks used disposable browser profiles and Linux or Surface performance was not measured here.

## November 28 · Workspace layout, action colors and native prompts

The local review covered the Library-to-Chat handoff, loss of source access, Settings discovery, sidebar focus, shared popup surfaces and action alignment at 360, 768 and 1440 CSS pixels. Browser sampling measured a minimum button label contrast of 4.50185:1 in 138 enabled and hover states. English and Arabic host-owned dialogs were exercised with isolated Electron state. Kit 2 remains on v7q pending review. [Test conditions and measurements](../../../docs/quality/evidence/starter-responsiveness-2026-11-26.md)

## November 27 · Local review pending USB promotion

On the 16 GB reference, the paired recorded turns took 7.84 and 8.98 s in the first worker test and 6.10 and 5.50 s in the final local review. All four time points miss the three-second voice goal. A browser frame trace found one visible answer, growing in order, and zero movement of the answer or editor through save. The 120-message typing test kept its reading position under CPU throttling. Task 9.29 remains open for product review before USB promotion. Physical Surface testing and language evaluation remain open. Kit 2 still runs v7q. [Measurements, controls and limitations](../../../docs/quality/evidence/starter-responsiveness-2026-11-26.md)

## November 27 · Kit 2 workspace and touch interaction

The current local master and kit 2 use `responsive-v7q-local`. The renderer changes cover Home, navigation and keyboard overlays, catalog loading, Library recovery, Activity history and polling, agent profiles, Settings and touch targeting. The production browser suite passed 420 checks. Both Activity protocols and touch hit testing passed three consecutive runs. All 1,325 USB payload files and 281 recipient files passed final verification.

A separate USB model run on the 16 GB reference machine produced short text in 2.08–2.51 s after a 70.58 s preparation. Auto voice took 23.46 and 12.71 s to first audio. The image took 27.07 s. The 12-page PDF took 46.66 s and included extra explanation. The 8 GB Surface, live acoustic tests and first-time user evaluation remain open. [Detailed measurements and scope](../../../docs/quality/evidence/starter-responsiveness-2026-11-26.md)

## November 27 · Kit 2 chat and voice interface

The v7n USB passed full payload and recipient workspace verification. Browser tests cover chat controls, reading position, editable drafts, audio state, returning from Talk, startup handoff, localized recovery and mixed-direction content. The production USB renderer measured 16.9 ms at p95 from input to the next animation-frame callback in a 120-message fixture with 4× CPU throttling. The real model run returned short text in under two seconds after preparation. Auto reached first audio in 23.39 s and 6.32 s. The Surface and live-microphone acceptance work remains open. [Measurements and test conditions](../../../docs/quality/evidence/starter-responsiveness-2026-11-26.md)

## November 27 · Kit 2 filesystem and startup requalification

The repaired physical kit and PC master are `responsive-v7m-local`. All 1,325 payload files and 281 recipient files passed verification. A changed Chromium settings log needed separate recovery after Windows repair. All three previously failed saved chats were oversized image turns. The current USB completed the Surface-sized image fixture in 25.17 s.

Tic-tac-toe survived the packaged native-to-renderer handoff and yielded focus on readiness. A picker error followed by a successful PC installation, detached-source startup, restored history and an independent model reply passed. A USB settings-write fault now reaches worker cleanup. Complete Windows and kit-level checks are recorded with their scope.

**The device remains a supervised pilot.** Prepared short chat began in 1.92–2.23 s. Voice took 30.11–42.57 s to first audio. An earlier client probe timed out during warm-up and one initial USB file read failed before a second complete readback succeeded. Keep the performance and media limitations in the batch record. [Incident audit, cost measurements and boundaries](../../../docs/quality/evidence/starter-responsiveness-2026-11-26.md)

## 2026-11-27 · Starter kit product and architecture audit

**Decision: keep kit 2 in supervised preview.** The v7h physical kit and independent PC installation work. Speed, first-use comprehension, real speech and answer quality on the intended machines still block general distribution. The 10 purchased drives can support a pilot. The current batch record marks the performance target false.

The audit used the v7h manufactured kit's existing isolated run, service log, SQLite task journal, screenshots and installer receipts. The test host was a 16 GB Core 7 240H on battery. Its USB held both models and disposable workspace data. The run used a real Go service and real inference workers with an automated Chromium renderer. A separate packaged Electron installation ran from internal storage. The physical Surface, live microphones, first-time participants and cloud comparators were outside these runs. [Detailed measurements](../../../docs/quality/evidence/starter-responsiveness-2026-11-26.md)

| Journey | What reached the user | Architectural or product finding |
| --- | --- | --- |
| Open from USB | 78.80 s from opening the test UI to model readiness. Three navigation round trips triggered one chat preparation. | Startup loads the 2B model with its 637 MiB vision projector; Knowledge also starts an embedding worker. Measure the benefit and cost of deferring each until needed, including the first image and first search. The installed app's separate 26.68 s startup used a different entry point. These timings are not a controlled storage A/B. |
| Chat | First visible text in 3.24, 2.88 and 2.97 s. A fresh text turn following an image took 8.43 s; the runtime re-evaluated 534 prompt tokens. | A resident model and a reusable conversation prefix are different. Measure the first useful words after each modality change, alongside queueing and decode. Do not count a status animation as an answer. |
| Read a field report | 92.89 s before visible text. The correct marker occurred on page 11. The answer ignored “only its code”, adding prose and an excerpt reference. | The agent's first call selected `task_find_tools` for a pump identifier already in the file, returned zero matches, then made a second model call. The two worker calls used 18.80 and 20.93 s. The enclosing task recorded 85.02 s as inference. These clocks cover different work. A benchmark that only matches the marker passes this answer. |
| Display progress | The PDF journal recorded 43 task events, including 28 in the final generating phase across roughly 36 s. The first visible answer and final answer were 30 ms apart. | Source-backed provisional text is withheld by design. The streaming callback still checks source access, and saving progress checks again, copies the task and persists it under the manager lock. Attachment checks can reopen and hash the original file. Measure individual spans; this trace does not attribute all remaining seconds to storage. Keep live revocation, durable acceptance, committed results and reconnect recovery in any optimization. |
| Read current state | During 14:35:52–14:37:24 local, the service logged 48 session detail GETs, 45 conversation detail GETs and 45 input-list GETs. Session detail median was 1.14 s, p95 1.74 s. | The renderer waits for all three reads. The compatibility session reconstructs history, checks source access and projects inputs while a job stream also exists. One scoped revisioned read with incremental events and snapshot recovery is a candidate. Route navigation and an older client must keep working. Request durations overlap. |
| Talk | Two four-second synthetic English utterances reached audio after 38.17 and 19.52 s. The second transcription request alone took 12.60 s. | Capture correctness improved. Conversational speech on the target profile is unqualified. Report end-of-speech, transcript, first stable reply and audible onset separately. Measure interference, interruption and real noisy speakers before changing models or promoting Auto as a primary action. |
| Knowledge and model quality | The USB workflow found the same document in five query languages. It indexed one candidate document. The separate E5 integration fixture has five competing sources. | Neither workflow rates local answer quality against ChatGPT/Claude or establishes speech quality across Africa. Blind-score useful output, omissions, invented facts, source location, formatting and abstention on frozen multilingual tasks. Record each supported language, accent, model and hardware profile. |
| Install and recover | The actual 9.17 GB installer recovered from an injected picker error and restored a saved conversation. The independently launched installed app answered in 3.87 s. All 240 recipient workspace files matched the backup after media verification. | Retain the preflight, staged publication and workspace recovery. The test supplied the OS dialog response. Real folder selection on an unfamiliar Windows device, drive removal at each phase and unassisted recovery remain meaningful gates. Both Windows executables in the audited v7h master were unsigned. |

**Repeat observations and corrections.** The instrumented v7i physical USB run recorded 46 session-detail, 47 conversation-detail and 46 input-list requests between submitting the PDF question and displaying its committed answer. The model found the identifier and again failed the exact-format instruction. The three short text turns each made 5, 6 and 5 reads of those endpoints respectively. Those counts include the submission and settlement paths. The requests have overlapping lifetimes.

The long-chat audit also reproduced visible input lag without model inference. A production renderer with 120 saved messages and 4× CPU throttling recorded 299 ms at p95 from input to the next animation-frame callback during a loaded, low-battery pass. After the machine was plugged in, the previous bundle reached 19.7 ms in another pass. These two conditions do not establish an optimization ratio. The source routed every draft write to all draft subscribers and rebuilt saved message rows during composer edits. Draft subscriptions now use the workspace and draft key; bulk restore and whole-storage invalidation retain their original reach. A stable copy action and memoized transcript keep saved rows off the typing path. The regression fixture checks all 62 characters, focus, reading position, message count and cross-tab changes. Physical Surface typing under simultaneous model inference remains open.

The final long-chat fixture counted zero unrelated voice-preference storage reads over 62 keystrokes, compared with 11,532 on v7i. An intermediate packaged USB run on v7k gave an incorrect answer about task-history references for the attached report. Its failed benchmark was preserved. After moving the user request behind the evidence and clarifying tool descriptions, two positive document cases found their distinct identifiers; the absent case returned UNKNOWN. Both positive cases failed the exact-format check. [Measurement details](../../../docs/quality/evidence/starter-responsiveness-2026-11-26.md)

**Current pilot master.** Kit 2 and the local master now use `responsive-v7l-local`. Full readback and the real USB workflow completed. The PDF answered correctly in 47.19 seconds; exact-format compliance was false. The batch retains the measured performance decision. [Final results and scope](../../../docs/quality/evidence/starter-responsiveness-2026-11-26.md)

**First impression.** The captured 1280 × 720 ready screen devotes about 340 px to navigation and empty history and asks “What would you like to work on?” The large waveform button sits beside a microphone. The image reply capture shows “Running · 1” alongside a visible answer. The screenshot establishes that these were displayed together; it cannot establish how long the label persisted. A customer should be able to identify the two voice actions, the status of their own question, where their data lives and one valuable offline task without explanation. The recorded layout checks give no typing-latency or dropped-frame distribution.

**A first experience worth testing.** In airplane mode, open a short local field guide, ask a practical question, jump to the exact supporting passage and return to the saved answer after reconnecting the drive. Include an unanswerable question in the same demonstration. Measure success with people who have never used OffGrid. A starter example must remain clearly identified, removable and separate from personal files. Visually engaging startup is independently valuable but cannot satisfy response-time or answer-quality criteria.

**Release evidence.** The full v7h Go suite passed on Windows with CGO disabled. The desktop suite passed 305 tests with four skips, and the continuous-voice browser suites passed 26 with three skips. These checks cover behavior, not comparative quality. The existing production contract already calls for same-fixture regression checks, 8 GB hardware, 100 document questions, fault injection, a 72-hour soak and a 30-day pilot. Attach those results to the kit identity before calling a profile ready. [Production gates](../../../docs/quality/production-readiness.md)

## 2026-11-11 initial implementation

- Root installer now verifies selected CLI/desktop payloads against the release manifest before use. Legacy mode also refuses missing internal checksums. Failed command substitutions propagate errors. Running OffGrid or llama-server and inspection errors refuse replacement; process termination and systemd stop were removed.
- Root and Unix desktop/archive payload copying now preserves app-relative audio/web and execution assets. Generated archive helper refuses running work. Windows CLI helper refuses active OffGrid/inference processes and process-inspection errors before replacement.
- `node --test scripts/maintenance/desktop-installers.test.mjs`: six tests passed, including generated archive execution with redirected disposable paths, active-process refusal, payload preservation and Windows inspection failure. The fixture prevents unrecognized absolute destination paths. No native install was performed.
- CLI UI, speech and inference discovery now includes executable-relative archive layouts. Explicit configuration remains first; execution pack discovery already supports executable-relative layouts and validates identity.
- `bash scripts/maintenance/test-installer-entrypoints.sh` passed valid fallback/checksum fixtures, corrupted/missing/duplicate/unavailable manifest refusal before extraction, process-state refusal and legacy service fixtures.
- `bash scripts/maintenance/test-executor-install.sh` passed version retention, full UI/audio payload copies, and pre-effect invalid version rejection.
- Focused discovery tests passed, followed by full `go test ./internal/audio ./internal/inference ./internal/server ./internal/execution` (all passed).
- Documentation links and strict OpenSpec validation passed. No native qualification claimed by these fixtures.

## Installation inventory

Existing application directory: `C:/Users/phil/AppData/Local/Programs/OffGrid LLM Desktop`. Initial process enumeration found no OffGrid/llama-server process. This must be rechecked immediately before installation. No current-user code-signing certificate was found; no private keys or credential values were read. No installed application changes have been made at this stage.

## Remaining

See tasks.md: runtime API verification, artifact trust and preview identity, full project/package verification, installed upgrade and actual response verification remain. Windows installer release qualification, signing/notarization and other native OS qualification are not established by this progress.

## 2026-11-11 local commit and first-use follow-up

- User requested a commit before 23:40. Local commit `2054693b` was created at
  23:36:15 +08:00, without pushing. It contains verified installer/hardware
  selection, payload discovery, guidance and fixtures. The exact staged snapshot
  passed all four Go audio/inference/server/execution suites, nine installer
  fixtures, root/executor Bash fixtures, documentation/source-size checks and
  release naming/context/finalization fixtures. See the installer change's
  verification.md for scope and test-environment corrections.
- Current first-use source adds explicit preparation with mode/size/progress,
  retry and cancellation. Native probes inherit cancellation and readiness is
  invalidated by configuration changes or a removed runtime. Focused runtime
  manager tests passed, including native helper success, failed help exit status,
  cancelled probe, corrupt download, single-flight refusal and removed binaries.
- Onboarding completion/dismissal is scoped to workspace and account, with a
  one-time binding of legacy presentation preferences. Saved chat history no
  longer counts as a new runtime verification. No conversations are migrated.
- TypeScript, API generation/check, translation integrity and UI production build
  passed. Playwright passed all 25 runtime-preparation/chat-readiness scenarios,
  then both returned-first-reply and denied-browser-storage scenarios (27 total).
  These use isolated browser/API fixtures, not actual model inference.
- The broader current-source Go run encountered
  `TestProcessProviderBlockedPipeWriteHonorsStopContext` at 5.86 seconds against
  its two-second bound. The unchanged test subsequently passed three isolated
  repetitions. This is not dismissed as a pass: the full run/server result and
  a serial full inference rerun still need collection before task 3.1 is checked.
- No application installation or public release was performed in this follow-up.

## 2026-11-12 preview build and native preparation

- Continued with an isolated source worktree at
  `D:/offgrid-distribution-preview-20261112-001` because other tasks were editing
  the shared workspace. Its initial source snapshot records 2,785 files; explicit
  build-runner and route-contract corrections were applied to both trees.
- Added native artifact trust inspection and a fail-closed release gate. The
  workflow downloads actual draft assets (including reused files), checks their
  GitHub SHA-256, then verifies Authenticode/publisher pin or Apple signature,
  team, Gatekeeper and stapled ticket. Six verifier/preview fixtures passed;
  Windows native inspection reported the cached local installer unsigned and
  release mode rejected it. This is not evidence of public release signing.
- Built `0.4.29-preview.20261111161627595.g2054693b`, with matching desktop,
  service, executor and terminal identity and verified packaged runtime/UI
  payloads. `preview.json` identifies the dirty source and UI build. Both NSIS
  and portable artifacts are unsigned and explicitly not release-qualified.
  NSIS SHA-256: `3269a0900333fa8d1fbab47215cebe1b8848334e97e27fbdc4074f01d48cb5fb`.
  Portable SHA-256: `35a90f6394779ee970b457034c7978fe2498971df387d6cb968a71c584a21614`.
- Build execution exposed two runner issues, both corrected: relative packaging
  hooks need the desktop working directory, and Go's `-trimpath` omitted linker
  metadata needed by the existing service-version gate. Failures now exit with
  a nonzero process status. The successful build passed the original gates.
- Frozen-source desktop suite: 201 passed, one directory-symlink test skipped.
  Installer plus trust/preview fixtures: 15 passed. API check, TypeScript and
  production UI build passed. Documentation: 355 files, no issues; source-size
  check passed. Workflow actionlint passed before the final credential-scoping
  adjustment; that adjustment still needs the final rerun.
- Runtime/chat browser suite passed all 25 cases. A dependency junction initially
  caused Vite font-access errors; dependencies were copied into the isolated
  worktree and the full 25-case suite passed again without that environment issue.
- A real isolated service began with no engine, inspected missing CPU readiness
  without writing files, then explicitly downloaded and digest-verified all
  18,506,923 bytes of pinned b10516. Its native capability probe reached ready.
  No model was downloaded. Evidence: isolated worktree
  `build/runtime-download-evidence.json`; only the owned fixture process stopped.
- Full Go run passed every package except the server's frozen route manifest,
  which needed the newly added `/api/v2/runtime` registration and count 153.
  Reviewed and updated exactly that entry; the complete Go rerun is in progress.
  The earlier inference pipe-cancellation failure did not recur in this run.
- Packaged desktop preparation/real-response qualification is in progress.
  The user's installed application has not been changed by this task. Other
  OffGrid build/install activity was observed and must be rechecked before an
  upgrade. Publisher credentials and native macOS qualification remain absent.

### Final suite follow-up

- `go test -p 1 ./...` in the isolated worktree passed after the route-contract
  update; server took 111.939 seconds, other unchanged packages used their passing
  cache. Full log: `build/distribution-go-check-final.log`. The earlier full run's
  only failure was the now-corrected route manifest.
- Final workflow actionlint and all six verifier/preview fixtures passed again.
- Packaged engine preparation succeeded, but the first Qwen2.5 3B response was
  correctly refused by the memory guard. Available machine memory was about
  2.25 GiB afterward. The UI retained the prompt and settings and offered a
  smaller model. This is not counted as successful inference. No memory guard
  was disabled and no unrelated process was closed. Next qualification must use
  a model fitting actual available memory or a less-loaded machine.

### Native installer and GPU follow-up

- User confirmed another installation task is still running. This task must not
  replace the main installation until that work has finished. The final preview
  should incorporate the later main-worktree language/model-choice edits before
  replacing that task's build; six app files had changed since the frozen source.
- A real CUDA-backed Qwen2.5 3B reply was produced by the preview, then by the
  disposable installed qualification build. Preparation reported NVIDIA ready,
  the response was saved, and setup completion was recorded. The full native
  harness is not yet passing: its older empty-composer Send-button assertion and
  image file-input selector needed alignment with the current UI. Those test
  selectors were corrected without changing product behavior. GPU evidence must
  name its actual backend rather than the harness's former hardcoded CPU label.
- Added opt-in `--gpu` to the native reply harness. Its isolated Windows
  environment now retains ProgramFiles/ProgramW6432: reproducing NVML under the
  previous minimal environment failed, while either machine installation root
  restored detection. Personal OffGrid settings/paths/auth remain excluded.
- The first disposable NSIS install copied and SHA-256-verified all 1,186 payload
  files and registered the expected unique app ID/version/path. Its test harness
  initially assumed an optional uninstall-registry InstallLocation property;
  verification was corrected to the actual bounded UninstallString.
- That first disposable installer exposed a real isolation error: despite its
  unique app ID/executable, the original package name caused it to overwrite
  `offgrid-llm-desktop-updater/installer.exe`. The installed application's exe,
  app.asar, service and UI matched the other task's terminal-language build.
  After verifying those identities, the cache was restored from that task's
  actual installer, only while the cached bytes still matched our test artifact.
  Restoration SHA-256: `F5E6CE9D36AD16B747FFBA5AED08D17A3517332B38D7CFBB7E275FB1A6F4A9D2`.
  Receipt: isolated worktree `build/cache-restoration.json`. This cache write and
  restoration are explicitly disclosed; application/workspace files were not
  written. The first qualification app was uninstalled and its registry key
  removed; the restored main cache remained unchanged during uninstall.
- A v2 disposable installer is building with a separate `extraMetadata.name`,
  and a builder-level assertion checks its actual updater-cache directory.
  Its native install verification also checks the separate cache and unchanged
  main cache. This v2 run, full native reply/restart completion and cleanup remain
  pending; task 5.1 is deliberately still unchecked.

### Completed disposable qualification and remaining native guard gap

- The v2 installer completed with its separate package/cache identity. All 1,186
  installed payload files matched their source hashes, its own registration and
  cache were verified, and the main installer cache remained unchanged.
  Installer SHA-256:
  `DCEF39B50314164D1D3F4C5E3670E9E61FE5A4AA520716960296888775B101E2`.
  Evidence: isolated worktree `build/isolated-installer-v2/install-evidence.json`.
- The full native reply/restart harness passed from that temporary installation:
  NVIDIA preparation ready, one Qwen2.5 3B submission, persisted reply
  `hello there` in 9,340 ms, workspace identity retained after restart, saved
  answer not replayed, and image draft preserved. Unsupported image inference
  was refused without creating a turn. This does not qualify successful vision
  inference or a CPU model reply. Result:
  `C:/Users/phil/AppData/Local/Temp/offgrid-desktop-native-reply-m5liok/result.json`.
- The temporary application was uninstalled. The original harness's 20-second
  observation window expired before cleanup completed; subsequent read-only
  verification confirmed both installation directory and registration absent,
  with the main cache still matching the restored installer hash. No repeat
  uninstall or manual deletion was used. Evidence:
  `build/isolated-installer-v2/uninstall-evidence.json` in the isolated worktree.
- Acceptance review found that native Setup also needs explicit handling for a
  separately running `offgrid.exe` or `llama-server.exe` and failed process
  inspection. Task 1.2 is reopened; successful helper fixtures alone do not close
  the requirement covering all maintained installer entry points.
- The concurrent installation task has added its own native process hook and
  cooperative desktop shutdown flow in the shared tree. Our overlapping new
  hook was removed from the shared tree, preserving that task's code; its three
  installer tests pass. A fail-closed candidate remains only in the isolated
  worktree. Its two tests pass, including actual PowerShell execution with
  mocked process enumeration, but it has not been compiled or qualified as a
  native installer and is not integrated into the current main source.
- Main upgrade remains pending the user's confirmation that the other install
  task has finished. Current source must be reconciled and rebuilt afterward.
  Actual publisher signing and native macOS qualification remain external gates.

### Native service-guard qualification

- Reinspection of `git show HEAD:apps/desktop/assets/installer.nsh` confirms the
  cooperative desktop shutdown hook was already committed. Earlier wording
  attributing it to newly arriving concurrent edits, and the initial concern
  about electron-builder's default force-stop path, were inaccurate. The actual
  missing coverage is separate service/worker detection and explicit reporting
  of failed process inspection. The existing hook is preserved.
- Added a native `nsProcess` guard in a separate include and a disposable native
  qualification harness. The shared installer does not yet include it. The
  isolated installer candidate checks the desktop, `offgrid.exe` and
  `llama-server.exe` before replacement and preserves the existing user-approved
  cooperative desktop quit flow. Unknown enumeration results stop with code 3;
  a matching active process stops with code 2. No PowerShell or name-based
  termination is used by the new guard.
- Thirteen compiled NSIS guard cases passed: absence permits a temporary marker,
  a live harmless owned process prevents the marker and survives, its subsequent
  exit permits the marker, and simulated inspection errors prevent the marker.
  Evidence: `C:/Users/phil/AppData/Local/Temp/offgrid-installer-guard-g42KzB/result.json`.
  The three existing installer tests also passed against the isolated candidate.
- Complete candidate Setup qualification is still in progress. Its first build
  failed because NSIS did not resolve a mixed-separator include path; the include
  was corrected to a Windows separator. This was a build failure, not a passing
  installer run. The shared installation remains untouched in this follow-up.
- The corrected full NSIS candidate built successfully. Artifact SHA-256:
  `1C5C77261F423644DD27E9AD7703BDC8B8FEA3A3046894195FEA82B8B62B079D`.
  Silent installation with a harmless owned `offgrid.exe` fixture refused with
  code 2 in 4,369 ms. The process survived; an existing sentinel file remained
  byte-identical; no payload files or uninstall registration appeared; the main
  and qualification updater caches stayed unchanged. Evidence: isolated
  worktree `build/isolated-installer-v3/refusal-evidence.json`.
- The first full refusal harness expected the target directory itself to remain
  absent. NSIS `.onInit` calls `SetOutPath $INSTDIR` before the process hook, so
  it can create an empty directory even on refusal. Inspection found an empty
  directory and no registration or cache change. The subsequent test checks
  existing file preservation and absence of added payload instead. This does
  not claim zero filesystem effects from starting native Setup.
- The isolated candidate preserves the original desktop quit hook and adds
  explicit inspection-error checks plus desktop/service/worker checks before
  replacement. The shared `installer.nsh` remains exactly at its committed
  version; only the new reusable guard and native test harness are present in
  the main worktree. Integration and a positive install of the final combined
  build remain pending the other installation task. Task 1.2 remains open.

### 0.4.29 release preparation and thread coordination

- The user expanded the goal to install, commit and release, then explicitly
  requested waiting for the other thread to finish. That thread is identified
  as `01a1b5d3-f785-77b2-8a32-20be2caca35a`, current turn
  `01a1cb73-9180-7212-a3a5-9a0346d73baa`. Read-only turn records and observed
  packaging processes confirm it is still preparing the localization install.
- The process guard is now integrated into the shared installer, retaining the
  committed quit flow. Its three existing installer tests passed. A temporary
  shared version bump to 0.4.29 interfered with the other task's package/service
  version check; only that version bump was restored to 0.4.28. The other thread
  rebuilt successfully with explicit 0.4.28 metadata. Further shared-source
  edits, installation and publication wait for that thread to finish.
- An isolated 2,798-file snapshot retains the proposed 0.4.29 version. It passed
  full `go test -p 1 ./...`, API contract, translation structure/completeness/
  consistency, TypeScript and production web build. Desktop tests: 202 passed,
  one platform skip. Logs: `build/release-0.4.29-go.log`,
  `build/release-0.4.29-web-build.log`, and
  `build/release-0.4.29-desktop-tests.log` in this isolated worktree.
- The concurrent task made further translation/test edits after that snapshot.
  Refresh it when the task finishes and rerun checks affected by those changes;
  these passing results are not evidence for unseen future source changes.
- GitHub reports 0.4.28 as the latest release. Repository secret names contain
  only DOCKERHUB_TOKEN and no repository variables: the Windows/macOS publisher
  credentials required by the new trust gate remain absent. No secret values
  were read. No new commit, tag, push or release was made.

### Final 0.4.29 local upgrade

- The other thread's turn completed at 2026-11-11 19:16:26 UTC. Its final
  localization source was incorporated before the 0.4.29 build. The final UI
  identity is `0cad8aa77f74918fb83a82079231be04e61124f8109908934dbae3053292f9d4`.
  Seven source/documentation/test files changed after the first release snapshot;
  no Go application code changed after its passing full run.
- Built both Windows artifacts with matching desktop/service/execution/terminal
  version 0.4.29. All original package verification hooks passed. Setup SHA-256:
  `e30d6807ab58c36e92ca6a78d7ea8dee7bf722f6d7c8ed44de705939676cb021`.
  Portable SHA-256:
  `5ef6c87c3e190def73b2eaea2b4902f010932c1eb151c187c5e547c2f9c7fd6e`.
  Native inspection reports both NotSigned and not-release-qualified. These are
  local candidates built before the final commits, not signed public artifacts.
- Final desktop checks: 202 passed, one platform skip. Translation regression
  tests: 11 passed. Installer/trust/preview fixtures: 15 passed. Documentation,
  source-size, repository hygiene, whitespace and strict change validation passed.
- Full browser run: 1,569 passed, 32 skipped, five failed. Two failures came from
  launching a standalone service without its packaged PDF worker. Two older
  account/workspace tests needed to explicitly dismiss the newly scoped setup
  dialog; they now assert it appears before continuing their privacy checks.
  The localization audit attempted to click background disclosures behind Help;
  traversal now scopes itself to the open modal. The affected five test files
  then passed using the packaged service: 108 passed, one skip. Product code was
  unchanged by these corrections. This is a full run plus a focused rerun, not
  a second all-green full run. Logs use `build/release-0.4.29-browser-` in the
  isolated worktree; post-build changes are recorded as test-only SHA-256 deltas.
- The main installed upgrade exited 0. All 1,186 payload files matched SHA-256;
  registration and executable version both identify 0.4.29. All 576 workspace
  files retained metadata, and files at most 16 MiB also retained exact hashes.
  The main installer cache matches the new Setup. The application stayed closed.
  Evidence: isolated worktree
  `build/release-0.4.29-windows/installed-upgrade-20261111-193202/result.json`.
  Rollback installer retained from the completed localization task:
  `D:/offgrid-llm/build/localization-completion-20261112/installers/OffGrid-0.4.28-windows-x64-setup.exe`.
- The installed executable then passed the native reply/restart harness in a
  disposable profile. NVIDIA preparation reached ready; one Qwen2.5 3B request
  produced `hello there` in 3,432 ms. Saved reply, first-answer completion,
  restart and image draft preservation passed; unsupported vision was refused
  without creating a turn. The normal workspace stayed unchanged, the source
  model retained its hash, and the test instance closed. Evidence:
  `C:/Users/phil/AppData/Local/Temp/offgrid-desktop-native-reply-wY7FS1/result.json`.
- Installed service SHA-256:
  `8cd0892b2a62c50bfd0553ffd6ddabc023406807633ecbe307f02c9b2b6cef48`;
  installed desktop SHA-256:
  `3b44236aaea6bc35e02c2ffecc55d23e8388fd0debb801ba1b285b8ebcf4ade5`.
  Native macOS signing/notarization, exact-revision remote CI and publication
  remain incomplete. No successful CPU-model reply or vision qualification is
  inferred from the GPU test.

### Reviewed source checkpoint

- Created focused local commits after the verified upgrade: `c2192d54` runtime
  preparation, `0df992d2` setup/appearance/localization, `145a005b` native upgrade
  guards and artifact trust, and `24f0cd7` version 0.4.29 and candidate notes.
  Package versions and lockfiles agree. The staged snapshots passed whitespace,
  credential-pattern, large-file and binary checks. Trust/preview regression
  fixtures passed again (six tests); maintained documentation had zero findings.
- The package source differs from the final commits only in the documented
  browser-test corrections, release/specification documentation and removal of
  trailing blank lines from the theme license notice. The installed artifact
  hashes above continue to identify the tested pre-commit candidate; they are
  not hashes of a future CI build. No application behavior was changed after
  installed qualification.
- GitHub still lists only `DOCKERHUB_TOKEN` among repository secret names and
  no repository variables. Windows/macOS signing and notarization credentials
  remain unavailable. The latest published version is still 0.4.28. The exact
  committed source must pass remote CI before a release can be qualified.

### First exact-source CI attempt

Run `43090219230` on `c27df6d05cfa2b12a6f4d07f1a6ce6e58f69cf25`
passed pinned parser/OCR builds, the offline document corpus, Python checks on
Windows/Linux and PDF-worker checks on Windows/macOS/Linux. The native macOS
desktop unit step failed because the new translation tests import TypeScript
before that job installed the renderer's dependencies. The workflow now runs
its existing locked renderer dependency install before those tests, removing
the duplicate install from the later renderer build. Local desktop checks
passed again (202 passed, one platform skip). This changes CI ordering only;
it does not change the installed application's behavior. The corrected revision
requires a new full CI run; the first run is not qualifying evidence.

The second run (`43091293641`, revision `23c2def9`) passed the previously failing
desktop test step and Apple Silicon packaged startup. The Windows terminal
fixture then exposed the same ordering problem for `node-pty`: desktop dependencies
were installed only in a later packaging step. The locked desktop/computer
dependency installs now also precede native terminal tests. The isolated local
PowerShell/ConPTY fixture passed command boundaries, Unicode, exit status,
directory changes and owned-shell shutdown without using the installed app or
normal workspace. These CI-order corrections still require a full passing run.

The Linux job in run `43091293641` completed successfully: the full browser
suite passed 1,574 tests with 32 skips, desktop unit tests passed 203, and
packaged startup/recovery, AT-SPI and browser-companion checks passed. Both macOS
native jobs passed. These results apply to that run's source, not future edits.

Run `43094887913` initially failed uploading the verified OCR artifact after
five service-response errors; the dependent jobs were skipped. Its failed jobs
were retried only after the run was terminal. In attempt 2, Windows passed the
dependency setup and desktop unit tests but the headless shell fixture timed
out with a device-attributes query and no prompt. The fixture had a PTY without
a terminal peer. It now attaches pinned `@xterm/headless` 6.0.0, matching the
desktop xterm version, so terminal queries receive normal parser responses.
The existing native command/Unicode/exit/directory/cleanup assertions remain
intact and passed locally. This is a test-only dependency and harness change;
remote Windows confirmation remains required.

Run `43143526633` at `a5a2797c` finished with 12 of 13 jobs passing; the
Windows shell fixture still exceeded its 20-second prompt deadline. The
isolated diagnostic run `43147100437` recorded all six shell probes and owned
shell shutdowns before its diagnostic Node process lingered until the job's
12-minute timeout (the run is cancelled, not passing qualification evidence).
With the stripped environment, startup took 12-24 seconds; the same production
shell integration with the inherited Windows environment started in 555 ms.
The fixture now inherits the Windows environment like the desktop while
redirecting profile, home and temporary paths to its disposable directory,
keeping `-NoProfile`, fixed commands, terminal replies and all assertions.
The corrected fixture passed locally, including Unicode, command boundaries,
exit status, directory changes and owned-shell exit. A new remote run is required.

Run `43149272418` at `9910102a` reached and passed all shell command assertions,
then failed the literal current-directory comparison. The fixture now resolves
the temporary directory to its native long path and compares Windows paths
without case sensitivity. The exact updated fixture passed locally and on a
fresh hosted Windows runner in diagnostic run `43150945412` (job `130959670915`).
This targeted success does not substitute for final full-source CI.

The user explicitly changed release direction on 2026-11-12: publish without
waiting for signing credentials. The manual unsigned-preview channel preserves
source CI, all platform assets, actual digest/native trust inspection and
container checks. It publishes trust reports, requires visible unsigned notes,
marks the release prerelease, and prevents stable container alias promotion.
Signed publication remains the default; signed/notarized qualification in task
4.3 remains unavailable and is not claimed for this preview. Finalizer, draft
asset access/channel isolation, release context, exact-source CI, container
alias and signature-verifier fixtures passed locally. Actionlint, documentation
checks and source-size checks passed. Local Bash fixtures used the existing
binary-mode jq wrapper; initial missing-jq/CRLF harness failures were corrected
without weakening the payload digest checks. Public publication is still pending.

Full-source run `43151142842` passed the corrected Windows terminal fixture,
then the installer fixture's Windows PowerShell subprocess could not discover
`Get-FileHash` under the parent PowerShell 7 module path. The test launcher now
removes only inherited `PSModulePath` for that legacy PowerShell child so its
built-in modules are discovered normally. All nine installer tests passed
locally with an intentionally conflicting PowerShell 7 module path. Hosted
Windows diagnostic run `43152327502` (job `130964207324`) also passed both the
terminal fixture and installer tests. Product installer code is unchanged by
this harness fix; the final revised source still requires full CI.

Run `43152537860` passed both macOS jobs and the Windows shell/installer
fixtures, but failed two stale UI harness assumptions. The Windows terminal
test selected an obsolete menu role/label; it now identifies the unique native
terminal action by its accelerator. Both that fixture and the browser identity
isolation scenario now explicitly dismiss workspace-scoped onboarding before
interacting with controls behind its modal. The observed engine-preparation
warning belonged to the isolated mock service, which lacks that endpoint.
The Linux browser run passed 1,573 tests with 32 skips and one failure at the
obstructed control; it is not qualifying full-source evidence.

During diagnosis, deferred-handshake regression tests independently demonstrated
that an old terminal visibility snapshot could overwrite a newer host event.
The renderer now preserves the newer visibility and focus instruction. This
ordering issue was not the cause of the observed onboarding obstruction.
All four ordering tests passed; the complete desktop unit suite passed 206
tests with one skip. A freshly built isolated Windows package, whose renderer
bytes matched source, passed the full native terminal fixture (input, Unicode,
search, clipboard policy, tabs, zoom, reload and owned-child shutdown).
Evidence: `C:/Users/phil/AppData/Local/Temp/offgrid-desktop-theme-GEyx7w`.
The corrected browser workspace/actor isolation test passed three consecutive
runs without retries. Source-size, syntax and strict OpenSpec checks passed.
These changes still require a new complete CI run. The local diagnostic package
was not installed over the user's app or designated a public release artifact.

Run `43155863841` at `6594e16a` passed both macOS native jobs and all document,
parser and Python jobs. Windows then exposed the same legacy-onboarding race
in the packaged browser fixture before reaching the terminal checks. The
browser, appearance, access and terminal fixtures now share a helper that waits
for the fixture workspace identity, dismisses its real setup dialog, and checks
that the workspace-scoped dismissal is saved. They no longer write the old
completion preference after initial migration. All four packaged Windows
fixtures passed locally. A terminal screenshot timeout was corrected by using
Electron native capture for its owned surfaces, as other packaged tests already
do; captures remain required and all terminal assertions remain intact.
Terminal evidence: `C:/Users/phil/AppData/Local/Temp/offgrid-desktop-theme-agC6YX`.
Browser evidence: `C:/Users/phil/AppData/Local/Temp/offgrid-packaged-browser-MoFpnn`.

A newly built isolated installer also passed clean install, bundled version,
installed startup, repair, checked/unchecked Finish, running-app refusal and
interactive uninstall, preserving its saved data and independent service.
Evidence: `C:/Users/phil/AppData/Local/Temp/offgrid-install-722f374b3a794204be4f15857440762a/diagnostics/result.json`.
The responsiveness probe separately passed real hidden/visible hangs, capture
deadlines and healthy capture. This test identity never replaced the normal
installation. Full-source CI and public asset verification remain pending.

The Linux job in `43155863841` finished with 1,573 browser tests passed, 32
skipped and one refresh-helper timeout. That helper inspected sidebar visibility
before mount and could select a desktop-hidden mobile trigger. It now waits for
the sidebar and checks the actual responsive breakpoint, matching the existing
Settings navigation helper. All 32 task-first and workspace-shell tests passed
against the built renderer with the real isolated service. A preceding local
development-server run passed 29 and timed out in three large locale loops;
the production-build run used the unchanged 30-second test deadlines and passed
all three. No application code or test timeout was changed for this correction.

Windows in run `43158106027` passed the corrected packaged browser, appearance
and access fixtures. Its terminal fixture then reached the default five-second
workspace-identity matcher deadline before the identity had loaded. That wait
now uses the fixture's existing 15-second UI allowance and reports the isolated
page state on failure. A local terminal rerun also exposed typing immediately
after pasted output but before the next PowerShell prompt; the fixture now waits
for the prompt before sending its following command. The complete native
terminal check passed with both waits, including capture and child cleanup:
`C:/Users/phil/AppData/Local/Temp/offgrid-desktop-theme-PoDOJf`.
The startup diagnosis still requires confirmation on the hosted Windows runner;
the longer bounded wait does not itself establish a passing release check.

## Exact-source release qualification

Full CI `43160128141` passed all 13 jobs for
`dc5eacdd491fae745bc2104206d78ff527a2eebf`. This includes Go tests/race checks,
API and renderer checks, 1,574 browser tests with 32 skips, 207 desktop tests
(206 passed and one platform skip locally), real speech acquisition/restart,
Linux native controls and packaged startup, both macOS architectures, Windows
native terminal/browser/access/appearance, and Windows installer qualification.
The hosted Windows installer passed clean installation, repair, both Finish
choices, active-app refusal, interactive uninstall, workspace preservation and
independent-service survival. The earlier revision `63cbaff2` also passed all
13 jobs in `43159526994`; qualification for the release uses the final SHA.

Tag `v0.4.29` was created at the final passing source. The explicit unsigned
preview workflow `43163576302` accepted its immutable source and created an
unpublished draft with source/channel markers. Public asset verification and
publication are still pending. The earlier local installation evidence remains
valid for that candidate; task 5.2 is reopened to install and verify the final
public Windows artifact, including the subsequent terminal startup correction.

The 0.4.29 release did not publish. All three container jobs failed because
the Docker UI stages copied only `compatibility.cjs`, while the renderer also
imports the shared theme catalog, language registry, select CSS and theme
notice. `.dockerignore` excluded those files too. Both Dockerfiles now copy the
five required shared assets and the ignore file admits exactly those inputs.
A separate CI job builds the real `ui-builder` stage through both production
Dockerfiles, catching this boundary before future release tags.

The user then explicitly requested direct commits/pushes to `main` and a new
release version. The failed 0.4.29 workflow was cancelled and its unpublished
tag is retained unchanged. Version 0.4.30 will be released from `main` after
its own source checks and artifact checks. Local Docker is unavailable, so the
new container-context builds must run on the hosted Linux runner; a normal
workspace web build alone is not Docker verification.

### 0.4.30 qualification and documentation captures

The immutable 0.4.30 application source is
`9d33af62035f63382294dc983d9461054a1d4c4c`, on `main` and tagged `v0.4.30`.
CI run `43164496473`, attempt 1, passed 13 jobs, including both production
Docker renderer contexts, Windows installer lifecycle and both macOS hosts.
The Linux job passed 1,574 browser tests with 32 skips (20.8 minutes), plus
six speech-acquisition tests and one restart test, but the runner cancelled the
job at its 30-minute limit. The GitHub check annotation explicitly reports
`The job has exceeded the maximum execution time of 30m0s`. Later Linux desktop
and native-control checks did not run. This is incomplete release qualification;
passing browser tests alone do not satisfy task 5.1. Attempt 2 retries the
incomplete job against the unchanged source.

The next main revision raises only this combined Linux job's outer timeout
from 30 to 45 minutes. The observed 20.8-minute browser run followed about eight
minutes of setup/Go/race work, leaving insufficient time for speech, native
controls and desktop packaging. Test commands, assertions and per-test
deadlines remain unchanged. This workflow adjustment does not retroactively
qualify the tagged 0.4.30 source or replace its pending complete CI result.

The release gate in manual unsigned-preview run `43166620275` refused that
incomplete CI result. No 0.4.30 draft or public release was created by that run.
After exact-source CI passes, a fresh publication attempt is still required.

The user's separate visual-documentation request was completed on `main` in
`7241a520` and `0987aa92`: eight current UI screenshots, a four-frame/16-second
GIF, full-width model/terminal README sections, and five byte-identical old
screenshots under `docs/images/old-images/`. Web captures use synthetic public
demonstration data; terminal captures run the actual locally packaged 0.4.30
CLI with an isolated temporary PowerShell drive and normal command reporting.
The optional web capture checks passed (2 tests), the full packaged terminal
fixture passed, the GIF decoded as four 1440x900 frames, maintained-document
validation checked 358 Markdown files with zero problems, and the source-size
ratchet passed. Native capture evidence:
`C:/Users/phil/AppData/Local/Temp/offgrid-desktop-theme-CnzQ5F`.
These documentation/capture-only commits do not alter application behavior or
the tagged release source. The documentation push explicitly skipped its own
CI to avoid cancelling the exact-source release retry; that retry must still
pass all required checks before publication.

On 2026-11-12, CI `43164496473` attempt 2 completed successfully for the same
immutable source, with all 14 jobs passed. The Linux job completed 1,574 browser
tests with 32 skips (17.0 minutes), six speech-acquisition tests, one restart
test, 207 desktop tests and 75 browser-companion tests. Native Linux controls,
packaged startup/recovery, browser attachment and appearance checks also passed.
The entire job finished within the existing 30-minute limit; the prospective
45-minute allowance was not used to qualify this tag. The main-branch timeout
adjustment is commit `f05163ea`, pushed after that success.

Fresh manual unsigned-preview release run `43172348254` accepted the passing
exact-source CI, created the draft, built the renderer and started container and
native-runtime preparation. Its automation runs from `f05163ea` while all release
payloads use tag `v0.4.30` at `9d33af62`. Final artifact publication, public asset
verification and the installed upgrade remain pending.

That publication attempt exposed a macOS automation defect: the preview build
received `CSC_LINK=''`. Electron Builder 26.15.3's macOS path distinguishes
null from an empty string, then resolves the empty certificate path to the
desktop source directory and fails with `apps/desktop not a file`. Windows
explicitly handles the empty string and completed its package/trust checks.
The preview build step now unsets signing and notarization variables before
invoking Electron Builder, keeps identity auto-discovery disabled, and passes
`--publish never` so only the maintained uploader/finalizer publishes assets.

Twelve executable shell fixtures exercise the workflow's actual build body
across macOS/Windows/Linux, signed/preview channels, and empty/nonempty dummy
credentials. They verify that preview variables are absent, signed variables
are preserved, and automatic builder publication is disabled. The fixtures,
workflow syntax validation and source-size checks passed locally. Native macOS
confirmation is still pending. This is an automation-only correction on main;
the immutable 0.4.30 application tag and its passing source CI are unchanged.

The automation correction is commit `1d90c4f1`, pushed directly to main. Its
complete CI run `43174829678` passed all 14 jobs, including the 12 preview/signed
environment fixtures, 1,574 browser tests with 33 skips, 207 desktop tests, 75
browser-companion tests and native package/installer checks. This supplements the separate passing
CI for the immutable application tag; native release macOS confirmation remains
pending the retry.

The first release attempt's ARM64 CPU container job `131028566228` passed and
uploaded its image. Its source OCR compilation took 2,377 seconds; the job did
not hang or require restarting. The combined AMD64/ARM64 CPU manifest also
passed publication and attestation. The NVIDIA job remains live at this point.

An independent public OCI manifest/config check then found that the NVIDIA image
had the automation revision `f05163ea` in `org.opencontainers.image.revision`,
although its build used application source `9d33af62`. The metadata action's
default label overrode the Dockerfile's application revision. Both CPU platform
configurations correctly identify `9d33af62`. The GPU version label is the image
variant `0.4.30-gpu`, which is expected and distinct from the application version.

The GPU metadata step now explicitly sets the application revision. A new
digest-bound registry verifier checks every required platform's configuration,
version label and application revision before reuse and after publication.
An identity mismatch requests a rebuild; registry/network or digest-integrity
errors fail the job rather than authorizing replacement. The verifier is loaded
from the automation revision separately from the immutable application checkout.
Six verifier tests, three executable reuse/error fixtures, existing container
channel/indexing fixtures, actionlint and the source-size check passed locally.
Against the current public registry, both CPU platforms passed and the incorrect
GPU revision was rejected with the intended mismatch status. The corrected GPU
image, native macOS retry and final public release are still pending.

### Final public release and listing verification (2026-11-12)

Release run [43181581522](https://github.com/takuphilchan/offgrid-llm/actions/runs/43181581522)
completed successfully from automation `820a9352`: 19 jobs passed and two
CPU-build jobs were skipped through verified reuse. The native macOS build
passed after the empty signing-variable correction. The NVIDIA image was rebuilt
with application revision `9d33af62035f63382294dc983d9461054a1d4c4c`.
The same automation revision passed all 14 CI jobs in
[43181516257](https://github.com/takuphilchan/offgrid-llm/actions/runs/43181516257).
The immutable application tag remains at its separately qualified revision.

Independent public downloads hashed all 17 assets against their GitHub API
SHA-256 digests and checked all 16 manifest entries. The first connection ended
after 11 verified assets; the remaining six were downloaded on retry. Successful
earlier checks were retained only after matching their asset IDs, sizes and
digests against the unchanged release metadata. The final check passed after
accounting for the user's explicit Latest promotion. Local receipts are
`build/release-0.4.30-public-verification.json`, the original/retry download logs,
and `build/release-0.4.30-public-final-check.log`.

The Windows Setup digest is
`cc0387c20c32d5d5aa28d7ade353641e7b4b5e4f47aa923cd89f50e0b3718335`.
Native local inspection reports `NotSigned`; both public trust reports remain
inspection reports with `trusted: false`. The payload was extracted and 1,188
files were hashed for upgrade preflight. No installed upgrade has occurred:
the user's Computer Use interruption was respected, and the local app remains
0.4.29 pending their response about resuming installation.

Digest-bound public OCI checks confirmed both CPU platform configurations and
the NVIDIA configuration identify the immutable application source. The CPU
index is `sha256:4bfabc3e01b9a99886dca8379db523a428d8460c1e62f41aaa15641cecb1e2a6`;
the corrected NVIDIA index is
`sha256:a8ce595c40514f6896dddf671402a116124495cff99a4b2f1b1228b0dfafd6d1`.
Attached attestation descriptors were present; this is not a claim of independent
cryptographic attestation-identity verification. All four stable Docker aliases
matched their saved pre-release baseline.

With explicit user approval, 11 obsolete GitHub drafts were removed. Before/after
API comparison confirmed all 53 published releases and their asset IDs/digests
were preserved, with the associated Git tags still present. The user then
explicitly requested Latest promotion and the clean title `OffGrid v0.4.30`.
GitHub's latest endpoint now selects 0.4.30 with `draft: false` and
`prerelease: false`. Unsigned/unnotarized disclosures, trust reports and
source/channel markers remain; no application tag, asset or Docker alias was
replaced by this metadata change.
