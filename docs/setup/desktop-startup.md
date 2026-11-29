# Desktop installation, startup, and recovery

The Windows, macOS, and Linux desktop packages use the same startup controller
and the same product UI. Installation and operating-system trust are separate
from connecting to an OffGrid service.

**Normal desktop installations include a native OffGrid service:** Windows uses
the bundled Windows service, macOS its bundled macOS service, and Linux its Linux
service. Ubuntu, WSL and Docker are not desktop prerequisites. They apply only
when you deliberately connect to a separately managed service running there.

The native desktop packages Whisper speech executables and their dependencies.
Windows and Linux also bundle Piper; macOS excludes Piper because the pinned
upstream archive lacks a required library. Speech model weights are separate,
explicit downloads. See the [platform matrix](installation.md#platform-capabilities).
Other speech architectures require their own supported runtime; see
[voice setup](../guides/voice.md). A connected external service uses its own
runtimes, not binaries installed on the desktop client's machine.

The main llama.cpp inference runtime is separate from the bundled OffGrid service.
When no suitable runtime is installed, first inference downloads a pinned CPU/Metal
runtime. Prepare it and verify a real model response before disconnecting from
the network. Windows CUDA is not automatically installed by that fallback.

The native inference worker must also have its platform dependencies. Windows
runtime bundles keep the required Microsoft C++ and OpenMP DLLs beside
`llama-server.exe`; users do not need Visual Studio or Linux to run that bundle.
Release packaging verifies this dependency set and starts the worker with a
restricted system-only search path before upload. The managed worker uses local
HTTP; OffGrid retains responsibility for authenticated service access and HTTPS
downloads. This packaging check does not certify model quality or repair an older
downloaded runtime. See the [current packaging evidence](../quality/evidence/workspace-experience-2026-10-30.md)
for what has actually been built and tested.

## Opening a workspace

On a local desktop connection, Chat prepares the selected installed GGUF model
when the service advertises `selected-model-preparation-v1`. The startup screen stays visible through **Preparing your model**, then fades into
the ready workspace. You can play **tic-tac-toe** while you wait. Tap a square to place X and the laptop replies with O. The board stays in place as startup progresses. The workspace opens automatically when your model is ready, even mid-game.

**Open workspace while preparing** lets you enter early,
type a draft and navigate while preparation continues. Sending a new message and
starting Talk become available when preparation settles. A failure offers
**Retry preparation** or **Open workspace**; the workspace also offers retry or
model selection and preserves the draft. Preparation belongs to the connected
workspace: leaving Chat and returning keeps the same pending or ready request.
Changing the selected model, signing out, or changing workspace cancels the old
request. The service reuses its startup-prefix receipt only for the same healthy
model process generation and foreground policy. The entrance does not return after you
have entered the workspace.

The native connection screen and workspace entrance share the OFFGRID mark,
typography and spacing. A thin animated line indicates ongoing work without
claiming a percentage. After a longer wait, the message explains that larger
models and USB drives can take longer. Model preparation never becomes a
connection-retry prompt merely because it is slow. System and app reduced-motion
preferences disable both the animation and the reveal transition.

This preparation uses the usual memory limits and shared model scheduler. It
does not download missing files, load every model, generate a hidden conversation,
or preload speech models. Startup from a USB can still take tens of seconds.
Supporting runtimes also evaluate the standard foreground chat instructions and
tool descriptions into the model cache with at most one discarded probe token. Preparation
waits for this step, so the first ordinary message can reuse that work. It does
not precompute an answer. Custom profile instructions, long history, attachments
or another request replacing the cache can require more prompt processing; every
answer still needs generation. Browser clients and older services retain
on-demand loading. The preparation API reports `prefix_prepared` separately from
model loading.

The desktop opens a lightweight, monochrome window before checking the service.
It leads with the actual connection state and any needed recovery action.
**Technical details** contains the desktop version, detected service version,
local address and elapsed time. It does not show an invented installation percentage.

The updated desktop uses explicit API and renderer/desktop bridge compatibility
for independently managed services. Different release numbers alone no longer
block a compatible workspace. The bundled service still must exactly match the
desktop package. Unknown old builds, unsupported protocols, or inconsistent
files remain blocked with a specific explanation.

The reviewed workspace-refresh renderer served by the reported 0.4.14 container
and the 0.4.15 build is supported through a narrow legacy mapping. This does not
qualify every older build. See [client contracts](../advanced/client-contracts.md)
for the exact mapping. Existing installed desktops need the new fix before they
can use this policy; editing source does not change them.

The service supplies the UI you see. Installing desktop alone does not update a
Docker service or its features. Reinstalling desktop is not a remedy for an
incompatible external service. When recovery is required:

- **Open existing web workspace:** continue using the identified service in your
  normal browser, with its existing models and history. This does not bypass the
  desktop's compatibility check or stop the service.
- **Retry connection:** after explicitly backing up and updating the external
  service, check it again. Repeated clicks never start duplicate child processes.
- **Use a separate desktop workspace:** start the bundled matching service on
  another loopback port. This is a different workspace with separate models and
  history; it does not import, upgrade or replace the existing workspace.

The isolated-workspace choice applies only to the current desktop session.
Quitting and reopening returns to the configured local service. The isolated
workspace's data remains on disk; it is not merged into the configured workspace.
Use this only when you want separate work, not as an upgrade workaround. To keep
using the existing container workspace, back it up and update that service, then
retry with a compatible desktop build. See [installation and upgrades](installation.md#update-an-existing-installation).

If the configured port is free, the desktop can start its bundled service using
the normal desktop workspace. An occupied, unresponsive or unidentified port is
never treated as permission to replace that service. Startup checks are bounded;
after a timeout, retry reconnects to an already-started child rather than
spawning another one.
If a previously attached external service goes offline, Retry waits for that
service to return; it does not silently start the bundled service in its place.
That ownership is now remembered across application restarts, separately for
each configured endpoint and desktop profile. If an external service starts later
than OffGrid, desktop shows **Waiting for your workspace** during a 30-second
startup grace period. It then keeps checking every five seconds and automatically
opens the workspace once its compatibility handshake succeeds. Recovery actions
remain available after the grace period; Retry starts a fresh bounded check.
Quitting, choosing isolated recovery or detecting incompatibility stops those
automatic checks. No empty Windows workspace is substituted. An external service
that never starts still needs its owner to start it; connection retry does not
start Docker/WSL or migrate container data. A missing or damaged settings write is
reported rather than silently ignoring the ownership record. Explicit separate
workspace recovery remains session-only and does not erase the external choice.
The record contains only a schema version, local endpoint and external-ownership
flag; it stores no credentials or computer-access permission. Older installations
learn this ownership on their first successful connection with the updated app.

For a container running in WSL, also check `wsl --list --verbose` in PowerShell.
A stopped distribution cannot serve the Windows desktop. Verify the URL from
Windows as well as from inside Ubuntu: success inside WSL alone does not prove
Windows localhost forwarding works. Keep your externally managed WSL/container
environment running. Desktop startup does not silently launch, reconfigure or
upgrade it; the native bundled-workspace option does not depend on WSL.

## Where work is stored

For a desktop-managed service:

| Mode | Workspace roots |
| --- | --- |
| Normal desktop workspace | `~/.offgrid-llm/data`, `~/.offgrid-llm/models` |
| Separate desktop workspace | `~/.offgrid-llm/desktop-workspace/data`, `~/.offgrid-llm/desktop-workspace/models` |

On Windows, `~` means your user profile, normally `C:\Users\<name>`. An external
service uses its own storage settings; Docker volumes are not Windows desktop
folders. Settings identifies the connected backend. Never connect two services
to the same writable workspace directory. See [workspace backup and
recovery](../advanced/workspace-recovery.md) before upgrading or moving data.

The updated Settings presentation has **Preferences**, **Workspace**, and
**Diagnostics** groups. Workspace shows the connected endpoint/version once;
Diagnostics includes API/UI identity and explicitly labelled desktop-local
folders, which are not container storage paths. Refreshing these details does
not replace or stop a service.

Closing a successfully connected window keeps the app in the tray where
available. Use **Quit OffGrid** to exit. Quitting stops only a child started by
this desktop; it never stops an externally managed container/service. Failed
first launches are not silently hidden in the tray. A stopped child returns the
window to recovery rather than leaving a blank page.

On Windows, the first close in each launch requests a quiet tray notification
explaining that OffGrid is still running and where to find Quit. Windows quiet
time or notification settings can suppress it. Closing does not stop active work,
and notification failure does not prevent closing or quitting.

Quit attempts cleanup of every owned component even if one reports a failure.
A failed or stalled preference save cannot prevent input and service cleanup.
The app waits for the owned service's exit acknowledgement after termination;
if stopping cannot be confirmed, it keeps ownership and shows an error so Quit
can be retried. It does not claim that a sent termination request proves exit.
Electron normally has separate renderer/GPU/utility processes, and chat and
embedding models can have separate owned workers. These are distinct from
duplicate application instances or orphaned workers; process counts alone do
not demonstrate a leak.

For isolated testing, set `OFFGRID_DESKTOP_HOME` to an absolute, empty test
directory before launching. This also isolates Electron's profile. Set
`OFFGRID_PORT` to the external test service's port. Do not point qualification
tests at your working workspace. Language and theme preferences are shared with
desktop startup/recovery presentation; unsupported locale values fall back to
English. Translation availability does not replace speaker/accessibility review.

## Installer appearance and OS warnings

Windows Setup retains native, accessible installation controls, per-user install
by default, and the option to change the install location/scope. Its branding is
monochrome and uses Segoe UI. The redundant license-acceptance page is removed;
the MIT license is still shipped inside the application resources. Welcome
and finish pages explain what Setup changes without repeating product
marketing. Uninstall explains that it removes the application and shortcuts,
while keeping models and saved work. Separately managed services remain yours
to manage. These screens use the same restrained artwork and typography.
Native installation details remain available: **Show details** expands the actual
installation log, including extraction, file copying and registration. Setup now
restores those log messages instead of showing an empty panel. A failure leaves
recovery guidance; it must not be read as a successful installation.

Setup declares system DPI awareness and uses 4× monochrome source artwork, native
Segoe UI text and a monochrome progress bar. It retains Windows focus indicators
and contrast handling. Moving between monitors with different scales and every
accessibility configuration still require separate qualification.

The Finish callback records whether you chose to launch; app activation runs after
the wizard closes. Setup no longer waits for application startup with a frozen
Finish window. Decompression, antivirus inspection and disk performance still
affect installation time; no artificial progress/acceleration is claimed.
Finish says **OffGrid installed**: application files are installed, but workspace
compatibility is checked when the app opens. Separately managed services,
including Docker, are not upgraded or stopped by Setup.

Reinstalling a running app asks you to finish active work and approve a normal
close. It does not use repeated PowerShell process scans or force-kill processes.
Older versions without the quit-request handler must be exited with **File → Quit**
or **Quit OffGrid** in the tray before Retry. Silent installation exits 2 if the
app is running; it does not silently interrupt tasks. An externally managed
OffGrid service or Docker container is not stopped by this process.

### Windows SmartScreen

The blue **Windows protected your PC** / **More info** prompt belongs to Microsoft
Defender SmartScreen. It is not an OffGrid dialog or a blue-screen crash. Changing
the installer design cannot suppress it safely. Verify the downloaded installer
itself, not just an apparently successful signing step in a build log:

```powershell
Get-AuthenticodeSignature -LiteralPath 'C:\path\to\OffGrid-Setup.exe' |
  Select-Object Status, StatusMessage, SignerCertificate
```

Direct downloads need a verified signing identity and consistently signed,
timestamped executables/installers. New signed files can still receive reputation
warnings; an EV certificate is not an automatic exemption. Self-signing is not a
substitute. Microsoft's Store-distributed, Microsoft-signed packages avoid the
SmartScreen download warning; merely listing a direct-download EXE is not that
distribution model. See Microsoft's [SmartScreen guidance](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)
and [signing options](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options).

Do not disable SmartScreen, Smart App Control, antivirus or organizational policy
to make the installer appear trustworthy. Signing requires account/identity
validation and release credentials; it cannot be manufactured by a source change.
Unsigned preview packages must be labelled accordingly.

### macOS and Linux

macOS releases need Developer ID signing and Apple notarization, including the
nested Electron helpers and bundled runtime, followed by signature/Gatekeeper
verification and stapling the notarization ticket where applicable. Ad-hoc
signing or `gatekeeperAssess: false` is not notarization. Do not remove quarantine
attributes as a substitute. See [Electron's macOS signing guidance](https://www.electronjs.org/docs/latest/tutorial/code-signing#signing--notarizing-macos-builds).

Linux has no Windows SmartScreen dialog. Keep package checksums/provenance,
executable permissions and platform dependency checks. Linux AppImage/DEB,
macOS Intel/Apple Silicon, and Windows Setup/portable remain separate packaging
targets; a passing Windows test does not qualify every other package.

## Verification and limits

`apps/desktop/test` covers version/build identity, hostile/occupied ports, cancellation,
single-flight startup, recovery states, workspace separation and IPC trust.
`scripts/test/test-desktop-startup.mjs` launches the real packaged Electron app
against disposable data and a local fixture, then checks the bundled Go runtime,
session-scoped isolated recovery, relaunch, keyboard recovery and external-service
ownership. CI runs it on Windows, Linux and both Mac architectures.

The separate Windows installer smoke builds a test-only application identity,
installs into a temporary directory, exercises the installed app, reinstalls the
same version and uninstalls while checking its workspace fixture is preserved.
It exercises the real Finish button with launch checked/unchecked, populated Show
details, DPI awareness, silent running-app refusal, and consent-driven reinstall.
It does not replace a user's real desktop installation. See the
[desktop development guide](../../apps/desktop/README.md) for the exact commands.

These checks are not qualification of every historical upgrade, elevated install,
SmartScreen reputation, notarization, or model performance.
The [quality evidence](../quality/README.md) records
which checks actually ran and which still require native hardware or signing
identities. No existing installation is updated simply by editing this source.
