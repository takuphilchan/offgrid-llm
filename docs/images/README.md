# OffGrid 0.5.0 interface captures

The [README](../../README.md) and [workspace tour](../guides/interface-tour.md)
show the interface from the 0.5.0 release source, captured on 29 November 2026.
The [manifest](captures-2026-11-29.json) records the dimensions, byte length,
SHA-256 and desktop renderer identity. The [previous set](old-images/README.md)
remains available for comparison. All current image links point into the
[0.5.0 image directory](v0.5.0/).

| Views | Capture method |
| --- | --- |
| Chat, Library, Models, Agents and Settings | Real renderer, English, OffGrid light or dark theme. Chromium renders a 1440 × 900 viewport at twice the pixel density. |
| Agent workspace | A workshop organizer asks for an agenda for 24 learners. The saved conversation and task receipts use sample data. |
| Starter entrance | The production startup HTML with a simulated starting service and a game played through touch and keyboard input. |
| Reader | An authored workshop handout served through the document reader's raster interface. |
| Quick window | Compact renderer in its input and reply layouts with an isolated desktop-bridge fixture. |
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

The tests write to `build/documentation-captures`. Publish the two
`auto-talk-*.png` files under their documented `voice-listening-*.png` names.

On Windows x64, use the [native capture script](../../scripts/maintenance/capture-desktop-docs.mjs)
with the source checkout's production renderer, matching CLI under
`build/windows`, desktop dependencies and terminal host under
`build/terminal-runtime/win-x64`. The script can also accept the executable
from a local packaged candidate with matching metadata.

```powershell
npm --prefix apps/web run build
node scripts/maintenance/capture-desktop-docs.mjs --source
```

The script runs CLI help and lists three sample workshop files. It enters a
question to show the handoff to Chat and stops before submitting it. Its local
provenance file includes the disposable profile path.

```sh
npm install --prefix build/documentation-tools --no-save --ignore-scripts gifenc@1.0.3 pngjs@7.0.0
node scripts/maintenance/build-documentation-gif.cjs
node --test scripts/maintenance/check-docs.test.mjs
node scripts/maintenance/check-docs.mjs
```

Review each image at reading size and verify the previous set against its
manifest before replacing the public assets.
