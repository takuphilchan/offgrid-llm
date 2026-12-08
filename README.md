# OffGrid

OffGrid brings local models, documents, and agent tools into one workspace.
Chat with your files on your own computer, open a quick window from another
app, or use the same service from the terminal. A prepared Windows starter USB
can carry the application, models, conversations, and settings together.

[Download v0.5.1](https://github.com/takuphilchan/offgrid-llm/releases/tag/v0.5.1) · [Quickstart](docs/setup/quickstart.md) · [Interface tour](docs/guides/interface-tour.md) · [Release notes](docs/releases/release-notes-v0.5.1.md)

![OffGrid Chat in light mode, showing a 45-minute field workshop agenda and a completed agent task](docs/images/development/agent-workspace-light.png)

*A sample workshop in the development build. [About the screenshots](docs/images/README.md).*

## Desktop download

Choose the **setup.exe** installer for Windows x64, the ZIP for your Mac's
processor, or the Debian package or AppImage for Linux x64. OffGrid 0.5.1 is
the latest release on GitHub. Its Windows installers are unsigned, so Windows
may display an unknown-publisher prompt.
The macOS packages lack Developer ID signing and notarization. Verify your file
against the SHA-256 list on the release page. [Installation and verification](docs/setup/installation.md#download-and-verify-a-release)

### Start from a prepared USB

Open **Start OffGrid.exe** from the drive on a compatible Windows x64 PC. The
launcher opens the workspace and prepares the selected model. You can open the
workspace early and write while it loads. Chats and portable preferences travel
with the drive. To work from internal storage, choose **File → Install on this
PC**, then open the launcher in the verified copy. Each copy saves subsequent
work to its own workspace. [Starter kit contents and hardware requirements](docs/development/offline-starter-kits.md)

![OffGrid opening a local workspace with a playable round of tic-tac-toe](docs/images/development/starter-startup.png)

## See the workspace

Start with a request, choose a model beside the composer, and return to saved
work from the sidebar. Agent profiles bring instructions and allowed tools into
Chat; Activity keeps execution, approvals, and recovery visible. The desktop
quick window provides a compact entry point while OffGrid runs in the background.

### Quick access from your desktop

Press **Ctrl+Shift+Space** on Windows or **Command+Shift+Space** on macOS to
open the compact input while OffGrid is running. Type a request, attach a file,
choose your model, or switch to voice without opening the full workspace.

![OffGrid Quick access with a draft request, attachment actions, model selection and voice controls](docs/images/development/quick-access-input.png)

The window grows to show your conversation. Expand it to continue in the main
workspace with the same draft and saved work. Change the shortcut in **Settings
→ Quick window** if it conflicts with another app.

![OffGrid Quick access showing a packing list for an offline workshop](docs/images/development/quick-access-reply.png)

### Files beside your work

Attach a file as a compact tile and open its source beside the conversation.
The reader keeps file tabs, page navigation, zoom, and download close at hand;
extraction coverage tells you which material still needs review.

![OffGrid document reader beside a draft, showing an authored workshop handout](docs/images/development/document-reader.png)

### Models

Browse the model catalog, compare requirements and review a download before
installing. **Installed**, **Discover models**, and **Search Hugging Face** keep
local models, catalog suggestions, and online search in distinct views.

![OffGrid model discovery with Qwen3.5, SmolLM3 and Granite catalog cards](docs/images/development/models-discover.png)

### Desktop terminal

Use the bundled OffGrid CLI and PowerShell from the Windows desktop workspace.
Terminal tabs retain their sessions when you return to Chat.

Choose **OffGrid CLI** to work in a local folder, or **Agent** to start with an
agent profile.

![OffGrid terminal welcome screen with OffGrid CLI and Agent entry points](docs/images/development/terminal-welcome.png)

Run commands in a terminal tab alongside your saved work.

![OffGrid 0.5.0 CLI help running in PowerShell on the disposable Demo drive](docs/images/development/desktop-terminal.png)

### Speak naturally

Open **Talk** for the full workspace listening view. With the required local speech
models and runtimes installed, automatic turn detection lets you finish speaking
before OffGrid sends your request. Text and voice share the same conversation;
automatic listening keeps a centered Stop Talk control within reach.

![OffGrid full workspace voice view in its Listening state, with its centered Stop Talk control](docs/images/development/voice-listening-light.png)

This is a demonstration of the listening interface using simulated microphone
input. See [voice setup](docs/guides/voice.md) for requirements and limitations.

### Hands-free computer tasks in development

The development build can use Talk with a desktop editor or a managed browser.
On Windows, the packing-list test checks a corrected file on disk. A separate
browser test opened a live Harare forecast and read its hourly data. The full
spoken edit, save, and reopen still needs a successful run with a physical
microphone and visible editor. The optional stock tool reads US closing prices
and has been tested with fixture data. The demo guide lists setup and results
for Windows, macOS, and Linux. [Hands-free device demo](docs/guides/hands-free-device-demo.md)

### Knowledge and agents

Reuse documents across conversations in Library, organize collections, and
choose the sources for your next request.

![Knowledge with three sample documents and source selection](docs/images/development/knowledge-library.png)

Configure an agent's instructions, model, and allowed resources for the work
you want it to do.

![Workshop assistant profile with instructions and model selection](docs/images/development/agent-profiles.png)

### Make it yours

Choose light and dark themes, text size, and reduced motion in **Settings →
Appearance**. Response settings let you display text as it is generated or wait
until completion. Voice, desktop shortcuts, storage, and access settings have
separate sections. Language availability and linguistic review are reported
separately from document and speech capabilities.

![OffGrid Appearance settings with theme previews, light and dark palettes, text size and reduced motion](docs/images/development/settings-appearance.png)

<details>
<summary>Watch the 16-second workspace tour</summary>

![Screenshot slideshow of Chat, model discovery, Knowledge and an agent profile](docs/images/development/workspace-tour.gif)

</details>

The [illustrated tour](docs/guides/interface-tour.md) shows the development
workspace with isolated sample data. The [0.5.0 release captures](docs/images/v0.5.0/)
are available for people using that version.

## Community

Join the [OffGrid Discord community](https://discord.gg/fc7EqyqHf) to ask
questions, get installation help, share workflows and demos, compare local
models, and help shape the project. Bugs and reproducible technical problems
should still be reported through [GitHub Issues](https://github.com/takuphilchan/offgrid-llm/issues).

## Run with Docker

Pin the release version for a repeatable installation.

```bash
docker pull takuphilchan/offgrid-llm:0.5.1

docker run -d \
  --name offgrid \
  --init \
  --restart unless-stopped \
  --security-opt no-new-privileges=true \
  --cap-drop ALL \
  -p 127.0.0.1:11611:11611 \
  -v offgrid-models:/var/lib/offgrid/models \
  -v offgrid-data:/var/lib/offgrid/data \
  takuphilchan/offgrid-llm:0.5.1
```

Open <http://127.0.0.1:11611/ui/>. The named volumes survive container
replacement. Keep the `127.0.0.1` binding unless authentication and a trusted
TLS reverse proxy are configured.

Useful container commands:

```bash
docker exec -it offgrid offgrid version
docker exec -it offgrid offgrid list
docker exec -it offgrid offgrid download phi-3.5-mini-instruct
docker logs -f offgrid
```

Use `0.5.1` for AMD64/ARM64 CPU or `0.5.1-gpu` for NVIDIA on Linux AMD64.
The unsigned preview workflow published these images under versioned tags.
The `latest` and `latest-gpu` aliases follow the signed release channel.
[Docker deployment](docs/setup/docker.md)

## Build and run from source

Saved chat supports streaming in the web and desktop UI. Choose **Settings →
Models & responses → Response display** for **As it is generated** or **When
complete**. Document validation and runtime capabilities can still delay display.
Response settings separate smaller interactive context from extended context without changing
external-agent allocations. See [inference performance](docs/advanced/PERFORMANCE.md)
for GPU setup, memory tradeoffs, and meaningful latency measurements.

Requirements: Go 1.25+ with the toolchain declared in `go.mod`, Node.js 22,
and npm. OffGrid uses a compatible `llama-server` on `PATH` when present;
otherwise the native CPU/Metal build downloads a checksum-pinned llama.cpp
runtime on first inference. For a custom or GPU build, set
`OFFGRID_LLAMA_SERVER_PATH` to its executable. `OFFGRID_BIN_DIR` selects the
native fallback install directory. The Docker image already bundles its
inference runtime.

```bash
git clone https://github.com/takuphilchan/offgrid-llm.git
cd offgrid-llm

cd apps/web
npm ci
npm run api:check
npm run build
cd ../..

version=$(tr -d '\r\n' < VERSION)
go build -trimpath -ldflags "-X main.Version=$version" -o bin/offgrid ./cmd/offgrid
./bin/offgrid serve
```

Open <http://127.0.0.1:11611/ui/>. These are Bash commands. For PowerShell,
native dependencies, isolated tests, and desktop packaging, use the
[build guide](docs/advanced/BUILDING.md).

Keep `offgrid serve` running while using another terminal for ordinary CLI
commands. Model listing and downloads intentionally go through that same service,
so the CLI, browser, desktop app, and container share one registry, permission
boundary, and durable download state. Set `OFFGRID_SERVER_URL` when the service is
not at `http://127.0.0.1:11611`.

The legacy terminal `run` path also resolves model files in the local models
directory. For a container-owned model store, use the web UI or run that command
inside the container; a host CLI does not automatically see container files.

The CLI is also the container entry point:

```bash
./bin/offgrid --help
./bin/offgrid search phi
./bin/offgrid search "large model" --files --limit 5
./bin/offgrid download phi-3.5-mini-instruct
./bin/offgrid list
./bin/offgrid run phi-3.5-mini-instruct.Q4_K_M
```

The catalog is a starting point, not a model-size limit. In the web/desktop app,
open **Models → Search Hugging Face** to search public GGUF repositories and choose
a specific file/quantization. Search uses Hugging Face online; installed models
remain available offline. See [model discovery and download recovery](docs/guides/model-discovery.md).

## Desktop app

Electron hosts the same React application and local API used by the browser,
so navigation, persistence, translations, model management, and authentication
do not drift between editions. Release automation builds Windows, macOS, and
Linux packages with the matching OffGrid runtime and UI.

For desktop development, start an OffGrid server first (a local binary or the
Docker container), then run:

```bash
cd apps/desktop
npm ci
npm run dev
```

If no server is already listening, the packaged desktop app starts its bundled
runtime. Desktop data defaults to `~/.offgrid-llm`.
Compatible external services can use a different release version. If a service
is incompatible, the startup window explains which component needs attention
and offers safe recovery choices. The installer does not upgrade Docker. See [desktop setup and
recovery](docs/setup/desktop-startup.md), including Windows SmartScreen and macOS
signing requirements. Source changes do not update an already-installed app.

## Interfaces

- OpenAI-compatible: `POST /v1/chat/completions`, `POST /v1/embeddings`
- Durable conversations: `/v1/sessions`
- Model catalog and lifecycle: `/v1/catalog`, `/v1/models/*`
- MCP and governed agent endpoints for external agent integration
- Native `offgrid` provider plugins for Hermes Agent and OpenClaw
- Versioned OpenAPI contract: `GET /openapi.yaml`

The source contract is [openapi.yaml](pkg/api/openapi.yaml). UI types are
generated from it; CI fails when generated types drift.

External agents connect to OffGrid as a native `offgrid` provider. Hermes and
OpenClaw share one managed setup and readiness lifecycle:

```bash
offgrid hermes install
offgrid hermes
offgrid openclaw install
offgrid openclaw test
offgrid openclaw run "Summarize this directory"
```

Run these on the machine where the agent should live. If you built from source
and did not add the CLI to `PATH`, replace `offgrid` with `./bin/offgrid`
(`.\bin\offgrid.exe` in PowerShell). When OffGrid runs in Docker, keep the
service container running but run the managed agent installer from the host;
`docker exec` cannot install an agent into your host environment.

The install command checks the OffGrid service and model, installs Hermes with
its official installer when needed, installs the provider, persists its
configuration without pulling optional npm/browser dependencies. Verify actual
inference with `offgrid hermes test`; full diagnostics remain available through
`offgrid hermes doctor`. Hermes requires at least 64,000 context tokens, so
the command stops with guidance when the running OffGrid service cannot supply
that window. OpenClaw uses its official installer when missing and a local
plugin that discovers chat models only. Lower-level provider commands remain
available through `offgrid integrations`. See the
[external agents guide](docs/guides/external-agents.md).

The shared commands are `offgrid integrations configure|status|test|run <id>`.
Use `run <id> "task" --model <installed-id>` for a temporary model selection;
`configure <id> --model <installed-id>` saves the choice. Setup, model-reply
verification and tool-workflow qualification are reported separately.

## Persistent data

Two roots are authoritative:

| Setting | Native default | Container default | Contents |
| --- | --- | --- | --- |
| `OFFGRID_MODELS_DIR` | `~/.offgrid-llm/models` | `/var/lib/offgrid/models` | GGUF and projector files |
| `OFFGRID_DATA_DIR` | `~/.offgrid-llm/data` | `/var/lib/offgrid/data` | sessions, users, RAG, runs, audio, audit, artifacts |

Legacy state is copied into the data root without overwriting newer files. The
legacy source is retained so migration is recoverable.

## Capability maturity

| Capability | Status | Notes |
| --- | --- | --- |
| Local inference and model switching | Core | `llama-server` is lifecycle-managed and loopback-only |
| CLI, OpenAI-compatible API, web UI | Core | Shared runtime and contract |
| Durable chat sessions | Core | Complete turns are persisted atomically |
| Model catalog/download/resume/verify | Core | Cancellation keeps resumable partial files |
| Authentication and permissions | Core for network use | Disabled in loopback quick start |
| Knowledge/RAG | Optional | Requires a compatible local embedding model |
| Agents and MCP tools | Optional, governed | Tool calls are policy checked; risky calls require approval |
| Talk and dictation | Optional | Requires local speech recognition. Spoken replies also require a configured voice. |
| Computer tasks | Preview | Native editor support varies by OS. Desktop and browser actions use the access granted for the task. |
| LoRA and P2P | Experimental | Availability depends on the runtime and deployment. |

## Development checks

```bash
node --test scripts/maintenance/check-docs.test.mjs
node scripts/maintenance/check-docs.mjs
go test ./...

cd apps/web
npm run api:check
npm run check
npm run build
cd ../..
go build -o bin/offgrid ./cmd/offgrid
# Runs the built UI against a real service with disposable data and a random port.
# Use bin/offgrid.exe on Windows. Install Playwright's Chromium once beforehand.
node scripts/test/test-web-workspace.mjs bin/offgrid

cd apps/desktop
node --check main.js
node --check preload.js
```

The CI workflow runs Go tests, contract generation checks, the UI build, live
browser integration tests, and native packaged-Electron startup/recovery checks. Set
`OFFGRID_E2E_URL` only for a disposable test service. Do not target your normal
workspace: integration tests deliberately create/delete fixture conversations.
Running `npm run test:e2e` alone starts Vite, whose API proxy targets port 11611;
use the isolated wrapper above for the full suite.

## Documentation

- [Documentation index](docs/README.md): current architecture, operations, contributing and quality entry points
- [Architecture](docs/architecture/overview.md)
- [CLI experience](docs/advanced/cli-experience.md)
- [Workspace UI](docs/advanced/workspace-ui.md)
- [Managing chat and agent history](docs/guides/history-management.md)
- [Workspace ownership, backup, and recovery](docs/advanced/workspace-recovery.md)
- [Maintainability and generation](docs/advanced/maintainability.md)
- [Quality evidence and acceptance gates](docs/quality/README.md)
- [API reference](docs/reference/api.md)
- [CLI reference](docs/reference/cli.md)
- [Docker deployment](docs/setup/docker.md)
- [Model management](docs/guides/models.md)
- [Knowledge and embeddings](docs/guides/embeddings.md)
- [Agents](docs/guides/agents.md)
- [Repository structure](docs/repository-structure.md)

## Security

The unauthenticated quick start is for loopback use only. Remote deployments
must enable authentication, restrict permissions, terminate TLS at a trusted
proxy, and review agent/computer-use policies. Do not expose model management,
terminal, or tool execution endpoints directly to an untrusted network.

With authentication enabled, conversations are scoped to their owner. Existing
unowned/local conversations remain accessible to administrators with `sessions:all`,
not ordinary signed-in users; no data is automatically reassigned or deleted.
Conversation names currently remain unique within an installation; creating an
existing name returns a conflict instead of replacing its contents.

Knowledge requests require the `rag` permission as well as `chat`, including when
made through chat or saved conversations. If knowledge storage or retrieval is
unavailable, the request fails explicitly instead of silently generating without
sources. No matching evidence also produces an explicit error; users can turn off
knowledge for a general answer. Failed storage initialization disables ingestion
without disabling ordinary chat.

Agent approvals now continue a saved run rather than resubmit its prompt. Each
approval authorizes one exact invocation, expires after 15 minutes, and is bound
to the initiating account. Restarted work requires explicit resume; a tool with
an unknown outcome must be inspected and reconciled, never silently replayed.
The web UI and `offgrid agent status/approve/deny/cancel/resume/reconcile` use the
same durable state. See the [agent recovery guide](docs/guides/agents.md).

Chat and agent drafts are saved locally as you type, separately for each account
and identified workspace. Previous account-only drafts require an explicit
**Restore previous drafts here** choice; originals and newer drafts are preserved.
Services without workspace identity keep new drafts in session memory only.
Drafts survive navigation and failed sends; browser storage failures show a warning.
Drafts are not encrypted or synchronized across devices. See the reliability plan
for remaining collection isolation, replayable chat progress, and release gates.

## License

MIT. See [LICENSE](LICENSE). OffGrid uses [llama.cpp](https://github.com/ggml-org/llama.cpp)
for local inference.
