# OffGrid documentation

Installing a public build? Start with the [0.5.0 release notes](releases/release-notes-v0.5.0.md) and [quickstart](setup/quickstart.md). For changes under review, read the [0.5.1 candidate notes](releases/release-notes-v0.5.1.md). The [hands-free demo results](guides/hands-free-device-demo.md) list the editor, browser and voice checks for each platform.

## Choose your next step

| I want to | Start with |
| --- | --- |
| See the current interface and where to find controls | [Workspace tour](guides/interface-tour.md), with [dated preview screenshots](images/README.md) |
| Install and ask my first question | [Quickstart](setup/quickstart.md) |
| Start from a prepared Windows USB or copy the kit to a PC | [Starter kits](development/offline-starter-kits.md) |
| Choose desktop, CLI, or Docker | [Installation](setup/installation.md) |
| Use my existing workspace after updating desktop | [Desktop startup and recovery](setup/desktop-startup.md) |
| Update a container without losing data | [Docker upgrades](setup/docker.md#upgrade-an-existing-workspace) |
| Find and download a model | [Model discovery](guides/model-discovery.md) |
| Dictate or hear an answer aloud | [Voice setup and controls](guides/voice.md) |
| Ask questions about local documents | [Knowledge and embeddings](guides/embeddings.md) |
| Run a task or connect tools | [Agents](guides/agents.md) and [MCP connections](guides/mcp.md) |
| Understand computer access and its limits | [Computer tasks](guides/computer-tasks.md) |
| Configure weather or stock lookups | [Forecast and market providers](guides/agents.md#optional-forecast-and-market-lookups) |
| Stop work or remove old history | [History management](guides/history-management.md) |
| Back up or restore work | [Workspace recovery](advanced/workspace-recovery.md) |
| Ask the community or share a demo | [Join the OffGrid LLM Discord](https://discord.gg/fc7EqyqHf) |

## Understand the workspace

The browser and desktop display the same UI from one OffGrid service. The service owns models, conversations, tasks, and data. Desktop can use its bundled service or connect to a compatible local service. Docker is a separate installation: updating Windows does not replace a running container.

Local inference does not require a cloud model provider. Downloads, public model search, remote MCP tools, and external websites use the network when requested. A remote tool receives the arguments sent to it; do not treat those calls as offline.

[Getting started](guides/getting-started.md) explains the main workflows. [Feature availability](guides/features.md) separates available paths from preview capabilities. The [quality evidence index](quality/README.md) links dated qualification records; a passing build is not proof of every platform, model, or task.

## Install and operate

- [Installation](setup/installation.md), [Docker](setup/docker.md), and [autostart](setup/autostart.md)
- [Desktop recovery](setup/desktop-startup.md) and [deployment](operations/deployment.md)
- [Models](guides/models.md), [model discovery](guides/model-discovery.md), and [Hugging Face downloads](guides/huggingface.md)
- [Voice](guides/voice.md): ASR/TTS selection, dictation, playback and troubleshooting
- [Multi-user access](guides/multi-user.md), [audit records](guides/audit.md), and [metrics](guides/metrics.md)
- [Performance](advanced/PERFORMANCE.md), [CPU support](advanced/cpu-support.md), and [low-memory tradeoffs](advanced/low-memory.md)
- [Appliance planning](setup/appliance.md) for shared offline installations

## Use the interfaces

- [CLI reference](reference/cli.md) and [JSON output](reference/json-output.md)
- [API reference](reference/api.md) and [OpenAPI source](../pkg/api/openapi.yaml)
- [Python client](../sdk/python/README.md)
- [External agents](guides/external-agents.md): Hermes and OpenClaw are separate runtimes, not OffGrid's governed runner

Replace `YOUR_MODEL`, `RUN_ID`, and `/path/to/...` with your own values. Copy an installed model ID from Models or `offgrid list`. Bash and PowerShell use different continuation and environment-variable syntax.

## Develop and qualify

- [Architecture](architecture/README.md), [operations](operations/README.md), [contributing](contributing/README.md), and [quality evidence](quality/README.md) are the maintained entry points.
- [Build from source](advanced/BUILDING.md) and [contributing](../CONTRIBUTING.md)
- [Architecture](architecture/overview.md), [repository map](repository-structure.md), and [client contracts](advanced/client-contracts.md)
- [Workspace UI](advanced/workspace-ui.md), [agent progress](advanced/agent-live-progress.md), and [maintainability](advanced/maintainability.md)
- [Preparing a version](reference/versioning.md), [verifying distribution builds](development/distribution-builds.md), and [publishing a release](advanced/releasing.md)
- [Preparing verified offline starter kits](development/offline-starter-kits.md)
- [Documentation standards](templates/README.md)

For substantive development, follow the [OpenSpec workflow](../openspec/README.md)
and continue an existing relevant change before creating a new proposal. Review
scope and acceptance scenarios before implementation, then record actual test
results. Small fixes and documentation corrections can use a focused patch and
checks without a full proposal.

## Plans and historical material

[Production readiness](quality/production-readiness.md) and the [roadmap](ROADMAP.md) describe unfinished work, not current guarantees. [Release notes](releases/) describe the version named in each file; old commands in those archives are not current setup instructions.

Report documentation problems with the page, installed version, OS, and exact command or UI step. Remove credentials and private task contents before posting an [issue](https://github.com/takuphilchan/offgrid-llm/issues). For questions, demonstrations, and community discussion, [join the OffGrid LLM Discord](https://discord.gg/fc7EqyqHf).
