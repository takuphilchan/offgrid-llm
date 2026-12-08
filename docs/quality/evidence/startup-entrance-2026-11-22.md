# Compact startup entrance — 22 November 2026

The owner rejected the expanded stack, glow, repeated greeting and visible timer,
then requested that animation remain and the recovery divider be removed.
This increment implements that direction in the isolated UI checkout. It does
not change the service controller, process ownership, authentication or native
startup-only IPC authorization.

## Result

- A 38px intact OffGrid mark sits beside the wordmark, with one localized status.
  The complete mark changes opacity over 2.8 seconds; its paths never separate.
- Native and renderer loading share layout and palette. Neither loads the legacy
  greeting carousel nor displays a seconds counter. No artificial delay or progress
  percentage was added.
- App and system reduced-motion preferences disable animation. Recovery also
  stops animation and retains readable reasons and explicit actions.
- Failed initial access stays in the same entrance. Retry repeats the existing
  initial reads; successful readiness removes the gate. A stalled bundle offers
  reload after 30 seconds while the app remains inert.
- Native recovery uses the same brand and flat surface. Technical details remain
  expandable without a horizontal divider. Existing local recovery, browser and
  help controls retain their authorization boundaries.
- Help, Workspace access and Settings search fixes are included in the renderer;
  their earlier evidence is in [the layout record](help-workspace-layout-2026-11-22.md).

## Actual verification

All logs are retained under `build/ui-completion` in the isolated checkout.

| Check | Actual result |
| --- | --- |
| `npm --prefix apps/web run build` | TypeScript and production build passed |
| `startup-readiness.spec.ts` | 13 passed: readiness, failed access/retry, failed bundle, motion, 29 locales, narrow/short/forced colors and transcript focus |
| `desktop-startup-craft.spec.ts desktop-surface-polish.spec.ts` | 15 passed |
| Final no-divider startup cases | 2 passed |
| `npm --prefix apps/desktop test` | 290 passed, 4 skipped |
| `test-desktop-startup-entrance.mjs` | 3 staged Windows cases passed: English light/dark at 100%, Arabic dark at 200%; native/renderer loading geometry, recovery, retry and actual workspace reveal |
| `test-desktop-help-panels.mjs` | 3 combined Windows cases passed: Help, Workspace, Settings result navigation and retained draft |
| Production responsiveness comparison | 1 passed; baseline/candidate p95 29.6/29.8ms, heap 12,828,152/13,273,912 bytes, 180/180 requests; existing thresholds unchanged |
| API schema, translation inventory, source-size checks | Passed; linguistic review remains separate |
| OpenSpec strict validation and maintained docs | Passed |

Native profiles use synthetic HTTP responses, no permission grants, commands,
personal data or service writes. Native busy presentation is held using a synthetic
host event against the actual packaged assets; retry/navigation and renderer
readiness use the real packaged controller. The 200% test reapplies stress zoom
after navigation; it does not claim DevTools zoom persistence. Slow states are
fixtures, not measurements of real startup duration.

Final startup captures and results:
`C:/Users/phil/AppData/Local/Temp/offgrid-startup-entrance-QlUT9S`.
Combined Help evidence:
`C:/Users/phil/AppData/Local/Temp/offgrid-help-panels-BWZ5GV`.
Stable preview copies are `build/ui-completion/startup-preview-light.png`,
`startup-preview-dark.png` and `startup-recovery-preview.png`.

Iteration history is retained: the first browser run needed a JSON import
attribute, the first hidden native capture had no compositor surface, and an
early 200% comparison crossed a navigation that reset test zoom. These were
corrected before the final passes. Vite development still reports its public JSON
import warning for the shared presentation catalog; the production build and
actual packaged locale/retry checks passed. Existing Vite configuration and
large-chunk advisories also remain.

## Staged identity and delivery

Candidate: `C:/Users/phil/AppData/Local/Temp/offgrid-ui-completion-package-7qnTMR/OffGrid`.

- Native archive SHA-256:
  `cb64f41bf064a3d5a123784c659bed68bed03097d349b0faf2262786a8ec62d4`.
- Renderer index SHA-256:
  `15a95ea235d3cfb02ec05d67c9ea00f9339bd4041b5fc767213a68010e6c602b`.
- Only `loading.html`, `startup.css`, `startup-surface.css` and `startup.js`
  differ from the installed native archive; 412 other native files and 166
  unpacked files match. All 67 renderer files match the production output.
- The desktop executable, service and document/OCR workers retain their verified
  installed hashes. No unfinished native backend/recovery implementation is copied.

The candidate was installed on **23 November at 22:18 China time**, after the
installed app was confirmed idle. The guarded installer verified the exact pair,
preserved all runtime hashes and changed no user data or active processes.
Rollback: `D:/offgrid-ui-20261121/build/ui-install/rollback-startup-20261123-221802`.
Actual installed startup/recovery/handoff checks passed in disposable profile
`offgrid-startup-entrance-7o37qA`; installed Help, Workspace and Settings navigation
checks passed in `offgrid-help-panels-kQBMMx`. Both include enlarged RTL coverage.
The installed loading capture was visually inspected, and all 67 installed
renderer files were matched to the qualified manifest. The finalized receipt is
`build/ui-completion/installation-startup.json` in the isolated checkout.

The owner subsequently authorized synchronizing the UI work into local `main`.
The original snapshot was used for a three-way merge, preserving the other
thread's newer voice and endpoint-owner behavior. No commit, push or publication
was performed. Main integration evidence is recorded separately from this
installed presentation package; the installed service and native backend remain
the earlier verified binaries.

Full repository CI, real models, other operating systems, physical assistive
technology and independent visual/linguistic review were not run in this increment.
This is scoped implementation evidence, not full-program release qualification.

## Loading indicator handoff, 30 November 2026

Electron first displays `loading.html` and then navigates the same window to
`/ui/`. Each document previously started its own CSS animation. In headless
Chromium on Windows, navigation near the first right-edge turnaround moved the
segment from 107.96 px to 0.26 px along a 176 px track.

Both documents now align the animation to the start time of their desktop
window. The same test measured 105.58 px at the turnaround and 103.86 px on
the return trip 183 ms later, after navigation. The absolute animation start
times in both documents matched to the millisecond. Enabling system reduced
motion stopped the scan. Restoring motion or retrying after a simulated startup
error returned it to the shared timeline.

The four Playwright suites covering startup, readiness, desktop presentation
and model preparation passed all 49 cases. The two desktop loading and welcome
controller suites passed all six cases. The handoff regression uses both startup
documents, Chromium's layout and animation clocks, and a fixture presentation
bridge. This run exercised source assets in a disposable browser profile.

The same regression was repeated using each Windows candidate's native startup
files extracted from its ASAR and its packaged UI served by its own isolated
service. Each service verified the selected renderer's build ID.

| Windows renderer | Segment position immediately before navigation | Next measured position | Difference between animation start times |
| --- | ---: | ---: | ---: |
| Previous `86830450` | 108.99 px | 1.33 px after 250 ms | 1,983 ms |
| Final `cd6c6bc7` | 105.57 px | 97.62 px after 350 ms | 0 ms |

All eight native startup assets extracted from the updated archive matched the
source bytes. The updated package passed the handoff, reduced-motion and Retry
checks. Chromium ran headless with a fixture desktop presentation bridge. The
installed app and the user's desktop were outside the test.

## 1 December 2026 follow-up

At 150% Windows display scaling, consecutive frames captured from the previous
packaged Electron window showed the scan at its rightmost pixel for 171 ms.
During navigation to the hosted workspace the track briefly moved vertically by
24 device pixels. Delaying the workspace entry script reproduced the movement
when the caption inset appeared. Switching to model preparation also moved the
track when the heading or description changed height.

The Windows preload now reserves caption space before the first workspace paint.
The startup layout anchors the track beneath the wordmark, and the scan reverses
with a shorter easing interval. In the updated package, across 224 sampled
frames, the rightmost position appeared in one frame and the track's vertical
position changed by at most one device pixel during navigation. Three compositor
reads during navigation were unavailable. With reduced motion enabled the bar
remained stationary. The hidden Electron window used a disposable workspace and
a delayed local service.

## 4 December 2026 Windows verification

Two hidden Electron runs of renderer `5ae1a319` at 150% display scaling measured
42 ms and 17 ms at the rightmost pixel at the first reversal. The second run
timed workspace navigation to coincide with that reversal. The track moved at
most one device pixel vertically in each run. The first run captured 239 frames.
The second captured 181 frames with one unavailable read. Both reached the
workspace without a blank track in the captured handoff frames.

The same renderer passed 59 compact-window, model-preparation and startup checks,
plus three native startup runs. Four additional hidden Windows runs opened the
searchable model picker, exercised menu placement at both display edges and
returned to a 164 CSS pixel input window with the draft intact. A regression
test reproduced the previous renderer's expansion to work height when the full
window's caption was still visible for a single compact frame. All of these
runs used disposable profiles and a fixture backend.

## 6 December 2026 compact menu verification

Checking the composer after dismissal missed a visible regression. In a hidden
Windows run of `5ae1a319`, opening the model picker increased the native window
height from 165 to 416 device-independent pixels. The three-model fixture
still used just one native window. This explains the blank surface below the
composer while the chooser was open.

The regression test records every move and resize of the parent, the draft's
on-screen rectangle and the menu's native owner. In the source run of
`7a3d1eb5` on a Windows display scaled to 150%, the 683 × 166 composer stayed
fixed while a 340 × 360 model menu opened six device-independent pixels below
it. At the bottom of the work area, the menu opened above the composer. The
test selected the last of ten models, dismissed nested agent settings and
returned a single disposable image from an intercepted Chromium file chooser.
Separate keyboard tests covered filtering, selection and focus restoration.
Physical mouse input, the visible operating-system file picker and other
desktop platforms still need hands-on verification.

The same checks passed against a separate copy of the extracted Windows x64
installer payload. The first and second model menus were observed after 839 ms
and 679 ms in that run, compared with 153 ms and 109 ms in the source run.
These measurements include test automation and stop when the hidden panel is
observed. The [updated screenshot](../../images/development/compact-model-menu.png)
uses the packaged composer and child window at their measured positions.
