# Hands-free desktop demo

Use this runbook to rehearse the development build in a disposable desktop account. Windows tests have saved and checked a temporary file and opened a live forecast in headless Chromium. The full spoken workflow with a microphone, a visible editor and an audible reply is still unverified on each target. On the recorded 4B starter run, the correction timed out with twelve notebooks still in the document. [Results by desktop](#what-can-i-demonstrate-today)

The [finish checklist](../quality/hands-free-demo-acceptance.md) lists the remaining implementation work, alternate spoken prompts and pass criteria for each desktop.

## Build and launch

The locally packaged Windows demo uses the AVX2 speech runtime measured on the Core 7 240H. It requires an AVX2-capable processor. To reproduce that configuration, set `$env:OFFGRID_SPEECH_CPU_VARIANT = 'avx2'` in the build shell before running electron-builder. The standard Windows build uses portable speech workers.

For a Windows rehearsal, use the unpacked application from the source build below and a copy of the prepared kit. Start the app from PowerShell in the disposable account, substituting your two directories. The environment settings in that shell apply to the service it launches. For a standard per-user installation, the Start menu entry is **OffGrid**. [Published downloads and verification](../setup/installation.md#download-and-verify-a-release)

```powershell
$kit = 'D:\OffGrid-Demo\prepared-kit'
$app = 'D:\OffGrid-Demo\win-unpacked'
$env:OFFGRID_LLAMA_SERVER_PATH = Join-Path $kit 'application\resources\bin\llama-server.exe'
$env:OFFGRID_ENABLE_EXECUTION_PREVIEW = 'true'
$env:OFFGRID_ENABLE_WEATHER = 'true'
& (Join-Path $app 'OffGrid LLM Desktop.exe')
```

In **Models**, select or import the local GGUF, recognition package and voice from the disposable kit copy. Enable stock quotes in the service environment as described below. Then follow **Prepare the session** to choose the demo folder and computer access from the input area. The packaged program was inspected on the development machine. A graphical rehearsal and timings from a real microphone are still required.

Build this checkout on the target OS. Use Go 1.26.6, Node 22.13 or newer, npm, Python 3, CMake and the platform C/C++ toolchain. Windows needs the Visual Studio C++ tools. macOS needs Xcode command-line tools and a macOS 15 SDK. On Ubuntu x64, install `build-essential pkg-config libatspi2.0-dev libgtk-3-dev libjson-glib-dev at-spi2-core` and the Electron/Chromium runtime dependencies. Use a working graphical session with a session bus. Prepare the build, weights and inference runtime while connected. [CI packaging commands](../../.github/workflows/ci.yml) · [Desktop build guide](../../apps/desktop/README.md)

Start at the repository root. Fetch the **ocr-runtime** artifact from a successful CI run for this checkout into `runtimes/ocr/worker/assets/`. For example, substitute its numeric GitHub Actions run ID for `RUN_ID` in the command below. The alternative is the repository's Linux source build. [Pinned OCR build](../../.github/workflows/document-ocr-runtime.yml)

```sh
gh run download RUN_ID -n ocr-runtime -D runtimes/ocr/worker/assets
node scripts/build/prepare-document-runtime.mjs
python scripts/build/prepare-ocr-runtime.py --assets runtimes/ocr/worker/assets
npm ci --prefix apps/web
npm run build --prefix apps/web
npm ci --prefix apps/computer --ignore-scripts
npm ci --prefix apps/desktop
```

Use `npm.cmd` on Windows if PowerShell blocks `npm.ps1`. In a clean disposable account, set `OFFGRID_LLAMA_SERVER_PATH` to a compatible local `llama-server` executable, or make it available on PATH. The unpacked desktop launches its matching service. Leave its local port 11611 free of other services. A service in Docker, WSL or on another machine requires a paired graphical companion on the target device. [Inference runtime](../advanced/llama-cpp.md)

**Windows x64**, PowerShell at the repository root:

```powershell
$version = node -p "require('./apps/desktop/package.json').version"
New-Item -ItemType Directory -Force build/windows | Out-Null
go build -ldflags "-X main.Version=v$version" -o build/windows/offgrid.exe ./cmd/offgrid
Set-Location apps/desktop
npx.cmd electron-builder --dir --win --x64 --publish never
$env:OFFGRID_ENABLE_EXECUTION_PREVIEW = 'true'
$env:OFFGRID_ENABLE_WEATHER = 'true'
& './dist/win-unpacked/OffGrid LLM Desktop.exe'
```

**macOS 15**, Terminal at the repository root:

```sh
version=$(node -p "require('./apps/desktop/package.json').version")
mkdir -p build/macos
for arch in amd64 arm64; do
  CGO_ENABLED=1 CC=clang GOARCH="$arch" go build -ldflags "-X main.Version=v$version" -o "build/macos/offgrid-$arch" ./cmd/offgrid || exit 1
done
cd apps/desktop
arch=$(node -p process.arch)
CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --dir --mac "--$arch" --publish never
package_dir=mac
if [ "$arch" = arm64 ]; then package_dir=mac-arm64; fi
OFFGRID_ENABLE_EXECUTION_PREVIEW=true OFFGRID_ENABLE_WEATHER=true "dist/$package_dir/OffGrid.app/Contents/MacOS/OffGrid"
```

**Linux x64**, shell at the repository root. Run in the desktop session under test. For Wayland, qualify the packaged desktop identity, shortcut portal and compositor separately.

```sh
version=$(node -p "require('./apps/desktop/package.json').version")
mkdir -p build/linux
go build -ldflags "-X main.Version=v$version" -o build/linux/offgrid ./cmd/offgrid
cd apps/desktop
npx electron-builder --dir --linux --x64 --publish never
OFFGRID_ENABLE_EXECUTION_PREVIEW=true OFFGRID_ENABLE_WEATHER=true ./dist/linux-unpacked/offgrid-llm-desktop
```

For the optional stock demo, also set `OFFGRID_ENABLE_MARKET_QUOTES=true` and supply `OFFGRID_ALPHA_VANTAGE_API_KEY` in the service environment before launch. The adapter reports US end-of-day closes. Public Open-Meteo access covers non-commercial use. A commercial deployment needs its licensed `OFFGRID_OPEN_METEO_API_KEY`. [Online tools and setup](agents.md)

## Prepare the session

1. In **Models**, install and select a local tool-calling language model, a compatible Whisper recognition package and a ready local voice. Windows and Linux can use a Piper voice. macOS has a system speech option when the service runs on the Mac and a local voice is installed. Allow microphone access in the OS and OffGrid. Speak a short test turn and listen to its answer. [Voice setup](voice.md)
2. In **Agents**, enable computer access and attach `weather_forecast` and, if configured, `market_quotes`. Select that agent in Chat before starting Talk. Open the shield beside the input. Its label shows the current access policy or status. On Windows x64, choose **Settings**, select an empty demo folder and approve edit access. For the editor-reopen demonstration, choose **Allow reopen**. Keep the editor and folder on the same device, with a second disposable document open. [Agent workspace](agents.md)
3. On Windows x64 with whole-desktop scope, choose **Full task access** for this desktop session, or review the individual task under **Needs access**. The Windows new-document profile recognizes Notepad version `11.2607.14.0` x64. On macOS, start with a locally selected TextEdit document in plain-text mode. Verified creation of a new TextEdit document is still pending. On Linux, select an editor locally to exercise inspection. The current AT-SPI document adapter cannot verify text-composition state and withholds structured edits. [Native editor support](computer-tasks.md#document-support-and-qualification)
4. Invoke **Quick window** from the editor. The default is Ctrl+Shift+Space on Windows and Command+Shift+Space on macOS. Check **Settings → Quick window** for the registered shortcut on Linux. Select **Talk** with an empty draft, leave its window visible, then return focus to the editor. Hiding the Talk window can release the microphone. If echo cancellation is unavailable, use **Talk now** to interrupt playback. Local Stop remains available in the app and tray. [Quick window](interface-tour.md)

To prepare weather browsing, use **Approve scoped changes** or **Full task access**. In the input shield’s **Settings**, expand **Approved browser sites**. Enter `https://open-meteo.com` under **Website (HTTPS)** and `https://api.open-meteo.com` under **Additional sites**. Choose **Trusted VPN routing** if the device uses that route, select **Allow**, and confirm on the device. The browser opens the dated forecast on the first matching source request. Site approval lasts up to one hour for the account, workspace, approval policy and network route. Stop, device lock and quit clear it. With **Ask every time**, review the site when the request arrives.

## Spoken rehearsal

In direct browser mode, a public hostname resolving to a reserved address can yield a verified forecast from the provider while blocking the source page. On a known, trusted VPN using fake DNS, the browser’s local **Network settings → Trusted VPN routing** option supports that configuration with the selected origins and TLS checks. [Managed-browser network guide](../../apps/computer/README.md)

- Disconnect the demo from the network. “Open Notepad and start a packing list for tomorrow's workshop. Add a projector, markers and twelve notebooks.” Then, “Actually, make that twenty notebooks and add an extension cord.” “Read that back.” “Save it as Workshop packing list.” On Windows, check the final filename, all four items and the corrected quantity in the reopened tab and in the approved folder. OffGrid reports disk verification and editor reopen separately.
- Reconnect. “Will it rain in Harare tomorrow afternoon?” “What about Saturday?” “Show me the source.” If you skipped browser setup, review the forecast site and its chart data origin in the access menu. Once the source is visible, ask “Which hour on this page has the highest chance of rain?” Check the answer against the page OffGrid read. [Managed browser](../../apps/computer/README.md)
- “Go back to my packing list and add umbrellas.” Check the intended document, verify one insertion and compare the other document with its original contents. Repeat with the intended document closed or unexpectedly changed. OffGrid should request a fresh selection or clarification before editing.
- “How did Microsoft and Apple do today?” Ask for the date, previous close and percentage change. Disconnect, ask again, then resume the local list. Try “stop speaking,” “stop the task” and “stop Talk” separately. Check the app, saved file and task history for repeated launches or edits after Stop or reconnect.

## What can I demonstrate today?

This checkout has a repeatable three-input editor regression, a managed browser probe that follows a real forecast to its hourly data, and a Talk interface test with synthetic audio. A visitor’s complete hands-free session still requires a disposable graphical host.

On 9 December 2026, a Windows rerun of the 0.5.1 code produced these results.

| Demo step | What the check verified |
| --- | --- |
| Correct and save the list | Three transcripts went through the service at both 4,096 and 32,768 tokens of context. The saved file in a temporary folder contained 20 notebooks and an extension cord. Replaying the inputs preserved one launch and one saved file. The editor and model were scripted. |
| Ask about Harare and open the source | Open-Meteo returned all six afternoon hours for 9 and 12 December in 2.26 s total. On the approved VPN route, isolated headless Chromium opened the 12 December chart in 5.26 s and verified its hourly data in 17.44 s from browser startup. The first hour with the highest rain probability was 15:00 Harare time at 9%. |
| Compare stocks | Provider fixtures passed for comparison against the previous close, dated end-of-day results, partial responses and provider outages. A live quote still needs a configured Alpha Vantage key and a provider-backed run. |

Windows now has a same-device reopen path. Its local supervisor checks both grants, file and folder identity, the receipt digest and the opened editor document. The controller can switch to an approved managed browser and return to an observed document. Fixtures cover name collisions, same-content file replacement and ambiguous document names. The supported Notepad build still needs a graphical run. macOS and Linux require a local window choice and lack this verified file-reopen route.

| Desktop | Talk, microphone and editor | Browser and providers | Physical cold/warm timings and remaining gate |
| --- | --- | --- | --- |
| Windows x64 | Talk renderer with synthetic audio. Scripted native editor and real temporary files verified creation of the corrected copy, collision handling and changed-source rejection. | Live Open-Meteo lookup and real isolated headless Chromium. On the approved VPN route, Chromium opened the Saturday chart, followed its dated data link and read the afternoon peak. Quotes used fixtures. | Unmeasured. Rehearse with a real microphone, modern Notepad, visible managed browser, second document, Stop and reconnect. |
| macOS | No physical demo run. TextEdit requires a local window selection. Verified new-document creation and same-device editor reopen are pending. | No macOS demo run with browser or providers. | Unmeasured. Check Accessibility consent, microphone, system voice and editing in the selected document. |
| Linux X11 | No physical demo run. The AT-SPI adapter supports selected-document inspection. Verified creation, structured editing and editor reopen are pending. | No X11 demo run with browser or providers. | Unmeasured. Record distro, desktop and editor. Check shortcut, local selection and Stop. |
| Linux Wayland | Same document-adapter limits as X11. No physical demo run. | No Wayland demo run with browser or providers. | Unmeasured. Check the packaged shortcut portal, compositor, native consent and local window selection in a Wayland session. |

On the Windows Intel Core 7 240H, a local fixture placed the forecast after 30,800 characters of navigation. Headless Chromium with Playwright 1.62.1 retrieved the correct passage in one tool call and 669 bytes. The previous implementation needed six calls and 34,145 bytes. Cold browser launch to passage was 433 ms versus 834 ms previously. Three warm reads took 12–15 ms versus 145–153 ms. No microphone, model or public network participated in these timings. Reproduce the fixture from the repository root after installing the computer dependencies and matching Chromium:

```sh
npm run browser:install --prefix apps/computer
node --test apps/computer/test/browser-structured.test.mjs
```

The Windows Core 7 240H speech test used files only. Piper 2023.11.14-2 with the kit’s English Lessac High voice took 12.46 s from text to complete WAV on first use and 2.45 s for the same words with the worker warm. On one identical 3.160 s clip (50,568 samples at 16 kHz), Whisper Small correctly returned “Make that 20 notebooks and add an extension cord.” With automatic language detection and eight threads, WAV submission to complete transcript took 71.21 s on the portable worker, 14.21/10.96 s on successive processes of the prepared kit’s AVX2 CLI, and 8.26/6.54 s on the first and warm calls of the AVX2 worker with OpenBLAS 0.3.33. All used whisper.cpp revision `51c6961c` and Whisper Small weights revision `5359861c`. The matched comparison comprised five transcriptions. In a separate four-utterance portable run, three finished, one paraphrase yielded “extension chord”, and the fourth exceeded the session’s four-minute limit. OS caches and background load were uncontrolled. No microphone, playback or LLM participated.

For a physical run, record OS/session, editor version, microphone and output device, CPU/GPU/RAM, inference runtime, model IDs/quantization and network state. Time a first turn after a fresh start, then repeat with warmed models and different wording. Use end of speech as time zero and record the first visible action, verified result and audible reply separately. Retain failures, stalls, uncertain edits and consent time. Historical starter turns reached first audio at 12.71 s and 23.46 s. Current end-to-end results are open on all four configurations. [Starter-kit evidence](../quality/evidence/starter-responsiveness-2026-11-26.md)

## Checks from the Windows development host

The browser suite exercised real isolated Chromium against a loopback site. The Talk suite exercised the production renderer with simulated capture, transcription, model replies and playback. Separate server fixtures ran editor creation, correction, repeated-turn identity checks and export through a scripted native host and real temporary files. They also exercised collision refusal and recovery without repeating an uncertain write. The source-reader timing test used an Intel Core 7 240H and Chromium from Playwright 1.62.1. The host provided no authorized microphone, speaker or graphical test session.

On November 30, 2026, the service retrieved both requested Harare afternoons from Open-Meteo in 5.08 seconds total. On the explicitly approved VPN route, headless Chromium opened the Saturday chart and clicked its own dated API link. The rendered data showed the highest of six afternoon probabilities at **17:00 Harare time on December 5, 69%, with 0.2 mm of rain**. The first browser attempt timed out on navigation. Two subsequent independent browser sessions took 19.99 and 4.31 seconds to open the chart, and 33.82 and 14.57 seconds from browser start to passage verification. The latter also checked the provider’s UTC offset against the requested local clock for every afternoon hour. The browser test used normal managed-tab and observation commands. A model and microphone did not participate. The Alpha Vantage tests used synthetic responses. Actual stock results need a service key.

To repeat with a current source, set `OFFGRID_TEST_PUBLIC_FORECAST=1` and run `go test ./internal/agents -run '^TestLiveInfoPublicForecast$' -v -count=1`. Set `OFFGRID_TEST_FORECAST_SOURCE_URL` to the decoded Saturday `source_url` from the receipt. Run `node --test apps/computer/test/browser-live-forecast.test.mjs`. Direct networking is the default. Set `OFFGRID_TEST_FORECAST_NETWORK_MODE=trusted-vpn` only for a locally approved trusted route. The test grants only the chart and its Open-Meteo data origin. [Managed browser test](../../apps/computer/test/browser-live-forecast.test.mjs)

The isolated Windows desktop suite passed 340 cases with four environment or opt-in skips. The first computer companion sweep had one loopback navigation timeout. The isolated rerun passed, then the full suite passed with two concurrent test files, 243 passes and seven opt-in or platform skips. A fresh Windows Go sweep passed 41 packages, including the full server and agent suites. One executor fixture failed its temporary-folder private-ancestry check on the workspace volume. The same test passed in 6.49 seconds using the account’s normal temporary directory. A later run hit Windows cleanup contention on the temporary executor binary. The final five-package sweep passed in full with the packaged executor and covered the executor, agents, server, inference and execution packages. It includes the previously failing folder-guidance and compact dictation cases. The web production build, TypeScript, API schema, translation checks and 39 strict OpenSpec validations passed. Check the evidence for the separate installed-model result. The 0.5.1 release commit subsequently passed all 19 hosted CI jobs. Physical desktop qualification remains open on Windows, macOS, X11 and Wayland. [0.5.1 CI results](https://github.com/takuphilchan/offgrid-llm/actions/runs/48089328477)

All 11 final access-menu and browser-preparation renderer cases passed. They exercised the input in Chat and Talk, keyboard dismissal, reuse of approved folders and grouped sites, scope changes, and manual takeover. In a separate host test, preparing the forecast sites opened zero browsers. The first matching source request opened one browser without a second confirmation.

Earlier 8,192-token fixtures took 11 and 16 decisions. The 4,096-token starter reserves 1,024 tokens for output and 512 for overhead. Its original scripted create/read-back and save took eight and nine decisions. OffGrid now follows an explicitly named app lookup and a dispatched launch with scoped read-only checks. With these changes, the desktop fixtures took six and seven decisions. The selected-window save took five. The real 2B kit model and synthetic editor completed a combined create/edit/save request in eight decisions and 151.5 seconds of runner time. Its second repetition reached the ten-decision budget without a file. The canonical three-transcript run separately admitted 30 decisions at 4,096 tokens under the selected conversation configuration. A larger profile completed its thirteenth decision with a 32,768-token context and a 4,096-token output setting. [Real-model runs and qualification](../quality/hands-free-demo-acceptance.md)

The real 4B model created and checked the original list in the simulated editor in 263.37 s from transcript submission in one attempt. On a separately worded correction from a verified fixture document, the unnecessary folder upgrade prompt was gone. The model searched for a save tool and exceeded the next request's input budget. After the discovery fix, replaying that lookup with the same tokenizer reduced the next input from 3,864 to 1,629 tokens. The scripted correction and save finished within budget. [4B trials and follow-up evidence](../quality/hands-free-demo-acceptance.md)

In the final real 4B rerun, the model continued after the lookup at 1,625 actual input tokens. It took six searches before asking for Notepad at 228.54 s. The fixture granted editor access. When the four-minute worker deadline expired, the document still contained twelve notebooks and the save turn had not started. This configuration needs further model qualification before the visitor-led correction demo.
