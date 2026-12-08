# OffGrid interface captures

The [README](../../README.md) and [workspace tour](../guides/interface-tour.md)
show the [development workspace](development/) captured on 6 December 2026.
The [capture manifest](captures-2026-12-06.json) records the source baseline,
desktop renderer identity, image dimensions and SHA-256 digests. The compact
model picker entry records the build used to recapture that view. For the public
0.5.0 download, use its [release images](v0.5.0/) and [November manifest](captures-2026-11-29.json).
See the [image archive](old-images/README.md) for earlier releases.

| Views | Capture method |
| --- | --- |
| Chat, Library, Models, Agents and Settings | Real renderer, English, OffGrid light or dark theme. Chromium renders a 1440 × 900 viewport at twice the pixel density. |
| Agent workspace and Activity | The conversation, tasks and recorded outcomes use workshop sample data. |
| Starter entrance | The production startup HTML with a simulated starting service and a game played through touch and keyboard input. |
| Reader | An authored workshop handout served through the document reader's raster interface. |
| Quick window | Compact renderer in its input and reply layouts with an isolated desktop-bridge fixture. |
| Action approvals and compact model picker | The Windows approval panel and floating model menu rendered in hidden Electron windows with disposable settings. The model image shows the composer and its separate menu at their measured screen positions. The transparent space between them exposes the page background. The selected policy and available models come from fixtures. |
| Automatic Talk | Actual listening view with a synthetic audio stream and simulated microphone permissions. |
| Windows terminal | Hidden Electron desktop with a disposable profile, real PowerShell, a 0.5.0 CLI built from source and a temporary workshop folder. The welcome and command-review images frame their controls at native resolution. |
| Workspace tour GIF | Four screenshots at 1440 × 900, with four seconds per frame. |

The renderer scenarios use sample API responses. They illustrate the controls
and workflows. For measurements of model performance, document extraction or
speech quality, consult the [qualification evidence](../quality/README.md).

## Refresh the images

From the repository root, install the web development dependencies and the
matching Playwright Chromium. Use a free fixture port.

```powershell
$env:OFFGRID_DOC_CAPTURES = '1'
$env:OFFGRID_FIXTURE_PORT = '5196'
npm --prefix apps/web run test:e2e -- documentation-captures.spec.ts documentation-agent-capture.spec.ts documentation-quick-captures.spec.ts talk-continuous-browser.spec.ts -g documentation --workers=2
node scripts/test/test-startup-game-interaction.mjs
```

The tests write to `build/documentation-captures`. Copy the two
`auto-talk-*.png` files under their documented `voice-listening-*.png` names.

On Windows x64, use the [native capture script](../../scripts/maintenance/capture-desktop-docs.mjs)
with the source checkout's production renderer, Go toolchain, desktop dependencies and terminal host under
`build/terminal-runtime/win-x64`. In source mode it builds the CLI in the
disposable profile. The script can also accept the executable
from a local packaged candidate with matching metadata.

```powershell
npm --prefix apps/web run build
node scripts/maintenance/capture-desktop-docs.mjs --source
```

The script runs CLI help and lists three sample workshop files. It enters a
question to show the handoff to Chat and stops before submitting it. Its local
provenance file includes the disposable profile path.

For the two desktop menus, point `$candidate` at a disposable unpacked Windows
build with the same renderer and desktop code as the rest of the captures:

```powershell
node scripts/test/test-desktop-approval-panel.cjs (Join-Path $candidate 'resources/app.asar') build/docs-control-images/approval
node scripts/test/test-desktop-command.mjs (Join-Path $candidate 'OffGrid LLM Desktop.exe')
```

The approvals image uses `en-light-344-scoped_changes-compact.png` from the
panel output. With `OFFGRID_DOC_CAPTURES=1`, the command-window test saves the
composer and menu surfaces and their native window bounds in `build/documentation-captures`.
The assembly step places those pixels at the recorded positions and leaves the
surrounding desktop transparent.

```sh
npm install --prefix build/documentation-tools --no-save --ignore-scripts gifenc@1.0.3 pngjs@7.0.0
node scripts/maintenance/build-documentation-menu.cjs
node scripts/maintenance/build-documentation-gif.cjs
node --test scripts/maintenance/check-docs.test.mjs
node scripts/maintenance/check-docs.mjs
```

Review the screenshots at reading size. Copy the selected output to
`docs/images/development/` and record its dimensions, byte count and SHA-256
in a dated capture manifest. Preserve published versions in their own directories.
