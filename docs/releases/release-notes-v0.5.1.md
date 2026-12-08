# OffGrid 0.5.1

The quick window keeps your draft in place while you choose a model, attach a
file or change response settings. In Chat and Talk, the shield beside the input
shows the current computer-access policy and opens requests that need a decision.
[Workspace tour](https://github.com/takuphilchan/offgrid-llm/blob/v0.5.1/docs/guides/interface-tour.md#quick-window-and-voice)

## Changes

- **Windows Terminal.** A click on OffGrid CLI, Agent, or PowerShell while
  Terminal is opening now waits for the connection and opens one folder picker.
  The footer shows **Starting terminal…** until the shell displays text.
  Returning to Chat cancels a launch that is still waiting for the connection.
  On Windows, Quit now recognizes when the terminal's shell processes have
  stopped even if another process still holds an output pipe open.
  [Desktop terminal](https://github.com/takuphilchan/offgrid-llm/blob/v0.5.1/docs/guides/interface-tour.md#desktop-terminal)
- **Desktop startup.** OffGrid can start with a new portable or alternate
  profile when the operating system’s usual profile directory is unavailable.
  If the selected folder cannot be opened, startup identifies the problem.
- **Quick window.** Its dropdowns float above or below the composer. Search the
  model list with the keyboard, click the same button to dismiss it, or press
  Escape to step back from a nested menu. The Windows startup progress bar
  stays aligned as the workspace opens.
  [Windows menu and startup checks](https://github.com/takuphilchan/offgrid-llm/blob/v0.5.1/docs/quality/evidence/startup-entrance-2026-11-22.md)
- **Computer access and Activity.** On Windows x64 you can choose **Full task
  access** once for the desktop session. Supported tasks reuse that choice
  within their scope. Folder and browser permissions remain available under
  **Settings**. Chat shows one work status. You can delete a chat and keep
  its task in Activity for inspection, including a task with an unconfirmed
  result. [Computer access](https://github.com/takuphilchan/offgrid-llm/blob/v0.5.1/docs/guides/computer-tasks.md) · [Chat history](https://github.com/takuphilchan/offgrid-llm/blob/v0.5.1/docs/guides/history-management.md)
- **Agent identity.** Selecting an agent gives its instructions priority over
  the general Chat instructions. Switching back to General restores your
  general preferences in the same conversation. [Agent profiles](https://github.com/takuphilchan/offgrid-llm/blob/v0.5.1/docs/guides/agents.md)
- **Document work.** An authorized task can save the editor text as a new file
  in an approved folder and verify it by reading the saved bytes. Windows
  includes a separate reopen action for the supported Notepad build.
  [Editor support by platform](https://github.com/takuphilchan/offgrid-llm/blob/v0.5.1/docs/guides/hands-free-device-demo.md#what-can-i-demonstrate-today)
- **Forecasts, quotes and sources.** An agent with the optional online tools can
  look up an hourly forecast in the place’s local time or compare US stocks
  using the latest reported close and the previous close. The managed browser
  can open the forecast source and read the page. Quotes require an Alpha
  Vantage key and use its end-of-day feed. [Provider setup](https://github.com/takuphilchan/offgrid-llm/blob/v0.5.1/docs/guides/agents.md#optional-forecast-and-market-lookups)

## What was exercised

Windows development checks covered the floating menus in hidden Electron
windows, selected-agent behavior with a local model, and a public forecast in
headless Chromium. Editor tests used a simulated native companion and real
temporary files. Stock tests used provider fixtures. An editing session with a
physical microphone, visible editor and audible reply still needs a hands-on
run on each desktop platform.
[Demo results and limits](https://github.com/takuphilchan/offgrid-llm/blob/v0.5.1/docs/quality/hands-free-demo-acceptance.md)

## Package verification

OffGrid 0.5.1 is an **unsigned release**. GitHub Latest points to the same
tag and downloads originally published as the unsigned preview. The Windows
packages lack a publisher signature. The macOS packages lack Developer ID
signing and notarization. Compare your download with the published checksum
and review the trust report for your platform.
[0.5.1 checksums](https://github.com/takuphilchan/offgrid-llm/releases/download/v0.5.1/checksums-v0.5.1.sha256) · [Installation and OS trust guidance](https://github.com/takuphilchan/offgrid-llm/blob/291377a384ff1fc70d7cdc50e8815ec22b7a11a2/docs/setup/installation.md#download-and-verify-a-release)
