# Feature availability

OffGrid provides local model inference and a shared workspace through its web UI, desktop host, CLI, and API. Availability depends on installed components, permissions, model behavior, and hardware. This page is a navigation map, not a production certification.

## Everyday workflows

| Workflow | What to expect | Read next |
| --- | --- | --- |
| Chat and drafting | Local generation with an installed chat model; verify important claims | [Getting started](getting-started.md) |
| Model management | Catalog/search, downloads, installed models, and recovery | [Model discovery](model-discovery.md) |
| Voice input and playback | Talk can send a spoken turn when you finish speaking. Dictation fills an editable draft. Read aloud plays an existing answer. | [Voice setup and controls](voice.md) |
| Document questions | Attach a supported file to one conversation, or index documents in Knowledge with a local embedding model for repeated use. | [Getting started](getting-started.md#ask-about-documents) and [Knowledge](embeddings.md) |
| Agent tasks | Durable jobs, visible tool activity, approvals, recovery, and bounded artifacts | [Agents](agents.md) |
| External tools | Administrator-managed MCP connections; calls may leave the computer | [MCP](mcp.md) |
| Computer tasks | Preview. A locally authorized desktop companion can work in supported editors and navigate a managed browser. The guide lists the controls available on each OS. | [Computer tasks](computer-tasks.md) |
| Forecasts and market quotes | Development tools. Open-Meteo supplies forecasts. The Alpha Vantage adapter requires a service key and uses the US end-of-day feed. | [Provider setup](agents.md#optional-forecast-and-market-lookups) and [demo results](hands-free-device-demo.md) |
| Shared access | Authentication and roles; not a guarantee of the entire planned project-sharing system | [Multi-user guide](multi-user.md) |

## Preview and optional capabilities

Computer drivers are not qualified for arbitrary applications or every model. Managed-browser vision is distinct from native desktop vision. Headless containers cannot control host apps by themselves. Follow the driver-specific limits rather than inferring capability from an enabled button.

Audio, P2P, LoRA adapter management, and external-agent integrations depend on extra components. Registering an adapter is not training a model. A benchmark command is not the planned versioned dataset/experiment workspace. Proposed features in roadmaps remain proposals until implemented and tested.

Hermes and OpenClaw use OffGrid inference but maintain their own agent runtimes and permissions. See [external agents](external-agents.md); their tools do not inherit OffGrid's approval guarantees.

## What local means

Model inference uses the configured local runtime. Installing software/models, searching public catalogs, using external MCP servers, and visiting public websites can use the internet. Review the destination and information sent before granting tool access. No cloud fallback should be inferred from a local model failing to load.

## Evidence and limits

The [quality evidence index](../quality/README.md) links capability-specific tests and remaining gates; [production readiness](../quality/production-readiness.md) owns release criteria. Keep implemented source, automatic test results, and real-hardware qualification distinct, scoped to their actual OS, hardware, model, driver, and workload. Do not convert unit tests, fixture success, or a published package into a universal quality claim.

For exact command syntax use the installed CLI help and [CLI reference](../reference/cli.md). For protocol details use the [API reference](../reference/api.md) and [OpenAPI contract](../../pkg/api/openapi.yaml).
