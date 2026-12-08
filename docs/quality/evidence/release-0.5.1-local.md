# OffGrid 0.5.1 local candidate

These checks ran on Windows x64 during December 6–8, 2026. The hashes below identify the local candidate used for those checks. To verify a download of the published 0.5.1 unsigned preview, use its release checksum list. [Published checksums](https://github.com/takuphilchan/offgrid-llm/releases/download/v0.5.1/checksums-v0.5.1.sha256) · [Release notes](../../releases/release-notes-v0.5.1.md) · [Release gates](../../development/distribution-builds.md#public-release-credentials-and-gates)

## Windows downloads

| Local candidate | Bytes | SHA-256 |
| --- | ---: | --- |
| `OffGrid-0.5.1-windows-x64-setup.exe` | 359,065,052 | `02c6d1b7a9de33b302b492366eddc88d1c4e8e52662b4550c02a0fd124bc30c7` |
| `OffGrid-0.5.1-windows-x64-portable.exe` | 358,839,526 | `6d8e7be502f310733ec2734302b533ff1b0cab95533748030078cebaf308d0cd` |

Windows reported both files as unsigned. The clean package uses the
checksum-verified Electron 43.7.9 distribution. An earlier attempt copied a
local Chromium debug log into the package. The clean build's runtime inventory
matches the pinned archive, and both its app code and terminal supervisor match
the copies used for the shell tests. Setup and portable embed the same archive
(`993fbbf520b592526fb60626e818ddd01399da2a778a873d0c78815973e722ea`).
All 1,347 extracted files matched the tested unpacked app byte for byte.

## Checks and failures

| Check | Local evidence |
| --- | --- |
| Version and desktop prerequisites | The compiled Windows CLI reported 0.5.1. The production web build, API schema check, localization checks and source-size checks passed. |
| Desktop unit tests | The final Windows run passed 392 tests, skipped four and reported zero failures. It includes regression coverage for the first Terminal click, profile selection and shutdown events arriving in either order. |
| Speech runtime build cache | All six focused tests passed after the cache check was corrected to accept CMake's Windows line endings in one generated manifest. A fresh extraction of 1,021 files matched an existing source/build pair and reused both compiled speech executables. This build-tool change followed packaging and is outside the shipped app. |
| Fresh Windows profile | The bundled Electron runtime reproduced `Failed to get 'userData' path` when it looked up the default profile in a disposable Windows environment. With the corrected bootstrap, Electron reached `ready` on first launch and reopen. Both runs reported the selected folder for profile and session data. The original dialog came from a temporary 0.5.0 test copy. |
| Unusable profile | With a file occupying the requested directory, OffGrid's main entry exited with code 1, preserved the file and made zero calls to the error dialog in hidden mode. The initial development-launcher attempt also supplied nonexistent OS directories and timed out. The rerun used an existing disposable OS profile. |
| Packaged profile selection | With the OS profile directories absent, the 0.5.1 executable used its explicit profile for the installer's quit command. A fresh launch and reopen both exited with code 0 and preserved a marker file. An invalid profile exited with code 1 and preserved the existing file. One clean-candidate repeat exceeded the fixture's 45 s wait for process exit. A timed rerun observed all three expected exits in 14.7 s, 15.3 s and 21.3 s respectively. |
| Test profile isolation | A startup-order check exercised the computer companion, recovery and approval-panel fixture scripts with a simulated Electron API. Each supplied an existing disposable directory for both `userData` and `sessionData` before `ready`. |
| Python | The SDK and runtime suites passed 198 tests and 14 subtests. One test was skipped. |
| Document preparation | A disposable 0.5.1 service passed four renderer scenarios. The PDF and DOCX exercise uploaded real files, read the stored originals back and verified them after draft removal. |
| Renderer scenarios | All 175 distinct tests recorded a pass across the Windows browser and disposable-service runs for renderer `ab7f4073e9abc28e291a4362dde83c9e17387297ea223fe3df738547f5b3ddf6`. One later popup repeat timed out during a 1.4-day run. Both popup scenarios passed twice on December 8, but the Edge workers exceeded their shutdown deadlines and the command exited with code 1. |
| Go packages | The Windows `go test ./...` run reported 40 passing packages, 24 without tests and two failed packages. Windows kept the executor fixture executable open during cleanup. The full executor package passed on rerun. The initial server suite timed out during a run spanning roughly 35 hours. Six targeted Linux race tests passed in the agent and computer packages. The broader race suite remains a hosted gate. |
| Windows server suite | The first complete Windows run finished in 35 min 47 s with 679 passes, 36 skips and 12 failures. After focused fixes, a fresh isolated run of all 727 top-level tests passed in 11 min 30 s using Go 1.26.6. It recorded 691 passes, 36 skips and zero failures. The skipped cases include installed-model, manual-host and other opt-in integrations. The Windows candidate’s `go-qa` folder contains the case-by-case results, fixture timings and checksums. |
| Public conversation journey | The initial run exceeded its six-second deadline during overlapping Windows checks. A timed run reached the persisted ordinary answer in 1.87 s with one simulated model call. Ongoing work finished in 3.17 s with two calls. These times start at fixture setup. With the public endpoint and coordinator sharing the production notification path, a subsequent run passed the original assertions in 3.08 s and 3.68 s. |
| Desktop and executor regressions | A sequential group reran the 12 Windows server failures and the related native IPC test. Ten of 13 passed, including both offline dictation context sizes, editor launch and readback, native IPC and the authorized worker running `go test .` in its approved folder. The executor fixture used the local Go toolchain with an offline standard-library cache. Long replies, save conflicts and dependent-worker follow-up still missed deadlines in that group. |
| Save and worker follow-up | After installer compression stopped, all seven approved-folder save cases passed in 66.54 s, including an existing name and a changed source. The worker subcases `integrated_followup` and `retained_followup` exceeded their shared 25 s deadline with the parent still `waiting_for_children`. That deadline covered the original edit, validation, a separate user continuation and the coordinator itself. With the coordinator running for the fixture lifetime and 25 s for each user command, all seven worker subcases passed together in 68.52 s. |
| Long reply | A twelve-sheet reference task requires 13 model decisions. One check missed its five-second deadline for the eighth decision. A standalone trace reached it 0.744 s after the seventh and verified the persisted reply at 9.433 s. The trace recorded 6.28 s of cumulative syscall wait, including 2.31 s flushing files on Windows. The earlier five-second gap remains unexplained. The final uninstrumented run passed in 5.96 s with a five-second stall bound for each dispatch and a separate five-second bound for the final chat projection. |
| Computer companion | The full run on Windows passed 246 tests, skipped seven and failed three. Chromium fixture navigation failed in the opaque-frame and click-first-download cases. Both cases passed on later runs. The original 51 MiB upload test also timed out. A trace showed the request completed after a duplicate 8-second listener rejected. All four file-transfer tests passed in headless Chromium after the fixture awaited its receiver's reply and checked the byte count and SHA-256. |
| Release workflow checks | Local workflow fixtures covered release preparation, assets and finalization. OpenSpec validated 39 changes and specifications. |

## Windows Terminal

On a hidden Windows desktop, Chat opened Terminal. Each launch requested a
folder once. The test supplied a disposable folder, and real PowerShell
printed both `42` and the folder name. Returning to Chat and reopening
Terminal preserved the two tabs. All times below start at the launch click.

| Build and conditions | OffGrid CLI startup message | OffGrid CLI readable prompt | PowerShell startup message | PowerShell readable prompt |
| --- | ---: | ---: | ---: | ---: |
| Development build during packaging | Unmeasured | 13.1 s | Unmeasured | 12.0 s |
| First packaged build during packaging | 7 ms | 17.6 s | 3 ms | 22.9 s |
| Same packaged build with less build activity | 5 ms | 9.9 s | 3 ms | 9.9 s |
| Clean candidate while compressing the downloads | 3 ms | 25.4 s | 1 ms | 5.7 s |
| Subsequent development cross-check | 7 ms | 21.3 s | 3 ms | 8.1 s |

In the clean candidate, the OffGrid CLI tab attached in 5.74 s and PowerShell
first reported its prompt at 25.36 s. The plain PowerShell tab attached in
2.16 s and reported its prompt at 5.66 s. In each case the terminal rendered
that text within another 60 ms. The test host had about 1.1–1.2 GiB of free
RAM during the shutdown sample.

The original supervisor missed its eight-second shutdown deadline when an
output pipe stayed open after Windows reported zero processes in its job.
After the fix, a supervised PowerShell run reported the empty job in 41 ms,
the supervisor exited in 83 ms, and its streams closed in 92 ms. The
regression that deliberately holds a worker output handle open passed three
times. In the clean candidate, Windows confirmed that the two PowerShell
processes exited in 86 ms and 102 ms after Quit.

The broader packaged Terminal suite passed all 18 reported checks. It exercised
the real Agent, CLI and PowerShell, tab switching, descendant cleanup on close,
reload and quit, draft restoration, search and display at 200% zoom. Clipboard
checks used an in-memory clipboard and synthetic keystrokes on the isolated
desktop. One earlier run misread a wrapped PowerShell prompt by looking only
at its last screen row. The corrected assertion reads the whole logical line.

OffGrid closed all windows and emitted its quit event in 259 ms on the clean
candidate. Windows reported process exit with code 0 another 16.0 s later.
An earlier packaged run took 94.3 s from the quit event to process exit. A
direct launch without Terminal or a debugger took 115.9 s from the quit
request to process exit. A minimal stock Electron window on the same desktop
took 24.1 s from its quit event to process exit. A development cross-check
recorded 134.3 s between those two events. The time spent after the quit
event still needs measurement on an interactive Windows desktop.

### Does a nearly full D: slow down Terminal?

The candidate ran real Windows PowerShell on a hidden desktop using one
disposable OffGrid profile. In each session, eight launches alternated between
equal-length disposable working folders on C: and D: in balanced order. The
app, Windows, PowerShell and the page file lived on C:. Both drive letters
were partitions on the same NVMe SSD. The table measures the time from
clicking **OffGrid CLI** to the first readable prompt.

| D: free | Available RAM during the eight launches | C: folder, median (range) | D: folder, median (range) |
| --- | --- | --- | --- |
| 1.13 GiB | 0.56–1.20 GiB | 7.04 s (3.88–10.81) | 3.99 s (3.81–4.80) |
| 3.06 GiB | 2.50–2.69 GiB | 1.87 s (1.79–2.00) | 1.83 s (1.79–1.86) |

Cleanup recovered 1.93 GiB from superseded unpacked installer fixtures. All
2,440 files in the two trees matched their retained installers. Both working
folders subsequently gave similar times. RAM availability and cache warmth
also changed between sessions, so the before-and-after difference cannot be
assigned to reclaimed storage alone. During a separate 90-sample observation,
median disk traffic was 629 transfers/s on C: and 2.5 transfers/s on D:.

On the later traced launches, the native terminal became ready in about
0.4–0.5 s. PowerShell then took about 0.8 s to reach the first instruction
in OffGrid's initialization. Installing the Enter key handler took about
0.12 s and creating the first command-tracking message took about 0.30 s.
In the earlier traces the terminal displayed the received prompt within
2 ms. A normal quit of the isolated app took 0.79 s on the later run,
including a 0.5 s delay in the test driver. The release's local
`storage-qa` folder contains the storage measurements and restoration steps.

Two experimental changes were tested in the disposable shell. Using the .NET
Framework JSON encoder produced a similar first-message time. Precomputing
the first message cut serialization from 355 ms to 28 ms, but the median time
from click through executing `6 * 7` and receiving the next prompt increased
from 2.39 s to 3.10 s (four runs per variant). The candidate keeps its
existing shell initialization.

## Public release and demo qualification

Publication requires hosted CI for the reviewed revision, the package and container matrix, trust reports and published checksums. The local Windows run covers part of that matrix. [Distribution guide](../../development/distribution-builds.md)

Physical microphone input, audible speech, visible native editing and live stock quotes still require separate demo evidence. The existing device record identifies each platform, provider and fixture used. [Hands-free demo acceptance](../hands-free-demo-acceptance.md)
