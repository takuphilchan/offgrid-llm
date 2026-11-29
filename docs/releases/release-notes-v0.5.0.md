# OffGrid 0.5.0

This release brings the Windows starter USB, desktop workspace, and terminal
closer together. A prepared kit can run from removable storage and install a
verified copy on a PC. The desktop installer and the prepared starter kit are
separate distributions. Models for a new desktop installation are chosen in
**Models**. [Installation](../setup/installation.md) · [Starter kit guide](../development/offline-starter-kits.md)

## Changes

- **Portable Windows workspace.** The root launcher resolves the kit relative
  to the executable. Conversations and portable settings travel with the
  drive. Installing on a PC checks capacity, copies the payload and verifies
  it before opening the independent workspace.
- **Startup and model selection.** The starter kit warms the selected model
  during startup. You can play tic-tac-toe or enter the workspace early.
  Model preparation survives navigation, and the picker shows the provider
  and selection for recognized model families.
- **Chat and voice.** Replies can stream as they arrive. Copy an earlier
  message or edit it and send it again. Chat settings expose custom
  instructions and supported sampling controls. Dictation leaves a silent
  draft alone, and automatic Talk keeps its stop control beside the listening
  indicator.
- **Documents and agents.** Library brings file import and collections into
  one place. Open Agents from the navigation rail to manage profiles, tools,
  and external integrations. Model files and a working runtime are separate
  requirements for external agents.
- **Terminal.** The Windows terminal opens a local shell or agent from a
  folder. Review the output of a single command, edit the excerpt, then bring
  it into Chat with a question.

See the [illustrated workspace tour](../guides/interface-tour.md). Startup,
response time, recognition accuracy and synthesis depend on the model,
hardware and language. The [starter kit measurements](../quality/evidence/starter-responsiveness-2026-11-26.md)
record the device and conditions for the reported results.

## Downloads and verification

This is an **unsigned preview**. The Windows packages lack a publisher
signature. The macOS packages lack Developer ID signing and notarization.
Download the package for your OS and architecture and compare its SHA-256
with `checksums-v0.5.0.sha256` on the same release. For containers, use
`takuphilchan/offgrid-llm:0.5.0` or `takuphilchan/offgrid-llm:0.5.0-gpu`.
[Installation and OS trust guidance](../setup/installation.md) · [Docker](../setup/docker.md)
