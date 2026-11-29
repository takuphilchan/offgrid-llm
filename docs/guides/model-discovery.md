# Model discovery and download recovery

OffGrid is not limited to its curated catalog. Larger models are available to
users with suitable hardware; there is no automatic catalog-sized RAM restriction.
Discovery requires internet access to Hugging Face. Ordinary local inference does not.

The small-model catalog includes Qwen3.5 2B, SmolLM3 3B, Granite 4.1 3B,
LFM2.5 1.2B Instruct and Gemma 4 E2B. The first three are starter suggestions;
older entries remain available for compatibility. These curated entries pin
their source revisions and weight hashes. The Qwen and Gemma bundles also
resolve their matching vision projectors. Downloading them does not qualify
vision, tool calling or answer quality on your hardware. Review each license;
Liquid's LFM license differs from the Apache-2.0 entries. Memory figures are
estimates, and runtime admission still checks actual capacity.

## Language and embedding models

**Installed** lists models you can use offline. The Hugging Face mark identifies
the repository search. A Qwen family mark on an installed GGUF comes from the
model header. An enrolled endpoint shows its engine when available. Administrators
can expand **Inference endpoints** to review access or check a connection.

If you arrived from a missing-model action in Chat or Agents, the development UI
offers **Return to your draft**. Setup refreshes model readiness but never sends
your text or downloads a model without your action. The return reference is
private, account/workspace-scoped memory; reloading loses that shortcut, not the
existing saved draft. Older services without workspace identity keep drafts only
in session memory and ordinary navigation instead of guessing a cross-workspace
return. For previous account-only drafts, **Restore previous drafts here** makes
copies only after your confirmation; originals and newer drafts remain intact.
If a conversation was removed during setup, its draft stays available without
being attached to another conversation or resubmitted.

1. Open **Models** from the destination rail. Choose **Discover models** for the
   curated catalog or **Search Hugging Face** for public repositories, then choose
   **Language** or **Embeddings** in **Model category**.
2. In **Search Hugging Face**, enter a model or publisher and choose **Search**.
   Typing alone does not send a query.
3. Choose **Review download** on a repository. Its decision opens in that result.
4. Read its model card and license. Select the exact GGUF file/quantization, then Download.

Switch to **Installed** to select a downloaded model. The category filter stays
available across these views; speech models have their own categories. See the
[current model screens](interface-tour.md#models) for the layout.

A single supported variant needs no file-selection step; alternatives stay in
the same card. Curated language/embedding models use the same review-then-download
flow. Review, variant selection and page navigation do not start transfers. The
older service may not support complete-model bundles. Services advertising
`gguf-bundles-v1` pin the source revision and verify SHA-256 identities for the
selected weights and matching vision projector. The initial review shows weight
size; download progress includes the companion once resolved. This GGUF path
still has no disk-space reservation/preflight; required free space stays unknown.

The list displays up to 1,000 repository entries, including nested files. Unknown
sizes are labelled, not presented as zero-byte models. Split weights and multimodal
projectors are excluded as standalone chat models. A complete-model download
includes one matching projector, not every quantization, draft model or importance
matrix. Ambiguous/missing companion layouts fail explicitly. Split shards are
still unsupported. Gated/private repositories
are not supported by the public browser discovery flow. Downloads require the
existing model-management permission; discovery does not grant extra privileges.

Repository/file-derived IDs prevent two publishers' identically named files from
sharing a download or installed identity. Catalog IDs remain unchanged. The active
download remains visible on the Models page even when another search is displayed.

File size is **not** total RAM/VRAM use. Runtime support for the model architecture,
context/KV-cache memory, available disk space, license, and model quality still need
checking. A successful download is not a hardware qualification or publisher endorsement.

### Repair an incomplete vision download

In an installed model's action menu, choose **Check and repair files** when its
download source is recorded. Otherwise find the original repository and exact
variant in Discover models; the installed variant offers the same repair action.
Repair verifies existing weights, downloads a missing companion and records its
model-specific association. It never replaces different existing weights. A
damaged managed companion is retained with a `.corrupt-…` suffix before repair.
An old generic projector from another model is never silently substituted.

For example, the Nemotron 3.5 Bolt E4B UD repository supplies `mmproj-F16.gguf`
alongside the chosen weights. Its other projector precisions are alternatives,
not additional required downloads. Companion files and receipts live under the
service model directory; they are not selectable chat models. Interrupted repairs
resume against their saved revision. Model deletion currently retains managed
companion/recovery data; no automatic cleanup of those files is claimed.

Image submission does not trigger downloads or switch models. Draft images stay
available after a readiness error. A complete installation still needs compatible
llama.cpp architecture/projector support and an actual image-response check.

Installed and discovered entries share readable identities and labelled sizes:
**Installed size** is stored model artifacts; **Download size** is a selected
variant (or a range for multiple catalog variants); **Repository size (all files)**
can include alternatives you will not download. Missing metadata stays **Unknown**.
Expand **Model details** for exact IDs, revisions and available provenance. Legacy
files without a source receipt do not inherit provenance merely by matching a
catalog filename. **Loaded** is a runtime state, not a quality certification;
**Runtime unchecked** does not mean a file is corrupt. An empty catalog is distinct
from having no installed models.

## CLI

Start or connect to the OffGrid service first. `list` and `download` are
service-backed operations; they do not silently edit model files behind a running
service. This prevents the UI and CLI from disagreeing about downloads or loaded
models. Use `OFFGRID_SERVER_URL` for a non-default address.

CLI `search` currently queries Hugging Face directly from the client process;
web search and service-managed downloads use the server's network environment.
Check both when diagnosing a Windows/container routing difference.

```sh
offgrid search qwen --limit 5
offgrid search qwen --quant Q8_0 --files --limit 5
offgrid search llama --ram 16
offgrid --json search qwen --limit 5
```

`--files` shows the filenames and individual download commands. Use the repository
and filename actually returned by the search:

```sh
offgrid download owner/repository --file model.Q8_0.gguf
```

`--ram` is an optional rough estimate filter, not a runtime guarantee. Omitting it
does not impose a hardware limit. Search has an overall deadline and at most four
concurrent file-list requests. Invalid options exit 2; upstream failure exits 1;
Ctrl+C exits 130. Search progress goes to stderr; `--json` output stays parseable.
`--all` can include gated repository metadata but does not authenticate gated downloads.
For a container-backed CLI, prepend `docker exec -it offgrid` (omit `-it` when scripting).

## Speech models from Hugging Face

Search and package-review errors keep their own recovery action: **Retry search**
repeats the failed query, and **Retry model review** repeats only its metadata
inspection. Editing the query cancels an older pending search. Inventory refreshes
do not clear those errors. After an uncertain installation reply, **Check saved
state** reads the existing operation history; it does not submit another download.

1. Choose **Models → Discover models → Speech recognition** or **Speech generation**.
2. Use a curated entry, or search Hugging Face by model or publisher. Speech
   searches do not apply the language-model GGUF-only filter.
3. Choose **Review download** on the result. A single supported package resolves
   directly; choose a variant inline only when more than one is supported.
4. Review package size, required disk space, source revision, license and runtime
   warnings in that card, then choose **Download** there. There is no separate
   file-collection or repeated review step for a single supported package.

Installation includes the declared **model artifacts**, not executable runtime
dependencies. Advanced offline folder import stays collapsed. Download size is
not RAM/VRAM demand; unknown sizes remain unknown, not zero. Keyword search can
return related repositories, but only complete supported layouts are installable.

**Installed** is a local inventory with a local filter. **Discover models** has
one explicit online search plus curated suggestions; it does not search merely
because you type or revisit the page. The view, category, queries and reviewed
results survive page navigation within the same workspace. Operations remain
reachable in either view. Category switches never place a speech model in Chat.

Installed, integrity checked, runtime compatible, smoke-tested and qualified are
independent states. A download never starts the microphone or places ASR/TTS
models in the language-model selector. Dictation and read-aloud require compatible
installed runtimes; see [Voice setup](voice.md) for selection and testing.

Supported recipes include English whisper.cpp `ggml-*.en.bin`, Piper ONNX with
its matching JSON configuration and voice model card, streaming Zipformer with
matching encoder/decoder/joiner plus tokens, sherpa-compatible Kokoro with
voices/tokens/license/eSpeak data, and the official Qwen3-ASR/Qwen3-TTS
Transformers layouts. Qwen packages accept only declarative safetensors,
configuration, tokenizer and codec assets; repository Python, pickle and
executable files are never downloaded or run. The initial Qwen profiles expose
English metadata and require their pinned OffGrid runtime adapters. Additional
ASR/TTS families are added through the same reviewed recipe registry rather
than by guessing from a filename. Incomplete, ambiguous or unrecognized layouts
are not installable. Search results are discovery leads, not compatibility or
quality certification.

Resolution downloads bounded metadata and small configuration/token/phonemizer
data only. It checks their immutable Git object identity before recording SHA-256.
Weights require upstream SHA-256/size metadata and are not fetched during search
or resolution. All required artifacts receive a pinned source and digest. The
resolver never executes repository scripts, installs dependencies, or unpickles
files. A missing digest, invalid pagination, changed identity, or missing dependency
is an actionable resolution failure, not a partially installable package.

Limits are 32 metadata pages, 20,000 repository entries, 16 MiB of metadata,
8 MiB per small resolved data file, 64 MiB aggregate data, and three minutes per
resolution. Installation still requires an explicit Download action. Public,
ungated Hugging Face repositories are supported; URL credentials/private access
are not. HTTPS redirects are limited to reviewed Hugging Face distribution hosts.
Existing proxy environment settings are respected; resolution does not restart
WSL, disable a VPN, or alter system routing.

Package downloads use durable operation IDs rather than simulated `.gguf` filenames.
The Models page restores their snapshots after navigation or reconnect without
submitting again. **Downloading → Verifying → Installing → Installed** separates
received bytes from publication. Expand **Package files** for individual progress.
Cancellation first enters **Stopping**, then settles; partial bytes are kept and
reported. **Resume** rechecks complete artifacts and continues the original pinned
source. A changed upstream default branch cannot replace the approved revision.

Recovery cards include the exact model/revision and remain reachable in both
Installed and Discover views. If reading download status fails, the last known
operation stays visible with **Check saved state**; a valid installed inventory
is not hidden. Legacy integrity-check results remain beside their model while
navigating within the same workspace. They are check results, not a continuing
guarantee about external file changes, and can be refreshed with **Verify**.
Restart never automatically downloads. **Discard partial data** confirms cleanup
of only that operation's staging/recovery data; installed models remain.

**Repair** downloads the exact source recorded during installation into separate
staging, verifies it, and preserves the previous package until publication is
durable. Leased/in-use packages cannot be replaced. Imported packages without a
trusted installation receipt require re-import. **Delete** removes only the chosen
revision and refuses competing/unfinished operations; cancel and discard those
first. User recordings, documents and original import folders are never removed.

### Service-backed package CLI and Python

```sh
offgrid model catalog --category asr --json
offgrid model search whisper --category asr --json
offgrid model discover ggerganov/whisper.cpp --json
offgrid model preview <catalog-id> --json
offgrid model install <catalog-id> --yes --detach --request-id <unique-id> --json
offgrid model status <operation-id> --json
offgrid model cancel <operation-id> --json
offgrid model resume <operation-id> --detach --json
offgrid model repair <completed-operation-id> --yes --detach --json
offgrid model discard <operation-id> --yes --json
offgrid model remove <package-id> --revision <revision> --yes --json
```

Use actual IDs returned by catalog/discovery. Repository preview/install additionally
requires `--revision`, `--variant` and `--architecture` from discovery. `asr`/`tts`
alias `speech_recognition`/`speech_generation`; `language` and `embeddings` expose
the typed legacy inventory too. All `model` commands use the authenticated service
client, so they share its network, storage, permissions and operations. Existing
`list`, `search`, `download` and audio commands retain their older behavior.

Without `--detach`, install/repair/resume poll status. Progress and license notices
go to stderr; stdout is JSON. Ctrl+C requests cancellation and exits 130; inspect
status if the service could not acknowledge it. Usage errors exit 2 and operational
failures 1. Identical request IDs deduplicate accepted source-bound work; changed
sources conflict. A fresh preview of the same immutable package can recover the
original operation, but never restarts it. See [Python examples](../../sdk/python/README.md#speech-model-packages).

## Language and embedding download recovery

- **Downloading**: transfer bytes and speed; Cancel keeps the partial file.
- **Preparing model**: bytes have arrived; OffGrid closes the file, promotes it,
  and refreshes its registry. 100% transferred does not mean the model is ready yet.
- **Ready**: the installed list has been refreshed.
- **Download interrupted**: an error and, when bytes were retained, Resume.

Download identity is the local model ID plus its repository and exact source file.
Resume preserves that identity, including a pending knowledge-enablement request.
OffGrid rejects reuse of retained partial bytes for a different source. Cancel
waits for the download worker to release its file before Resume becomes available.

On Windows the Hugging Face downloader now flushes and closes its own handle before
renaming `.gguf.tmp`. Brief sharing/lock violations receive bounded retries. A
persistent lock or permission/storage failure leaves the partial data available
for inspection/retry and never deletes the existing destination to force a rename.
Close applications using the file and choose Resume (or repeat the CLI command).
Do not disable antivirus or delete all model data to work around a file lock.

Source changes are not installed updates: already-running desktop apps/containers
need a separately built and explicitly applied package/image before these fixes appear.

## Search and installation troubleshooting

| What you see | What to check |
| --- | --- |
| Search unavailable or timed out | The service's network/proxy path for web search and downloads; legacy CLI search uses the client's network |
| No complete supported speech package | The architecture and required artifacts, not just the publisher name; an ASR search result may be an aligner or unsupported conversion |
| Missing upstream SHA-256 identity | Discovery could not establish an immutable artifact identity; do not bypass the check or substitute another model's digest |
| Needs attention | Read the operation's error and retained-byte state; use Resume for that pinned operation after addressing its cause |
| Installed but runtime unavailable | Inspect runtime dependencies/profile compatibility; downloading the same weights again will not install a runtime |
| An explicit model selection stopped working | Confirm the workspace and revision, then select a supported model in Voice settings |
| Package is in use | Finish/cancel its speech work and allow idle unloading before repair/removal |

Search and recovery must not silently disable a VPN, change proxy trust, discard
partial data or start another service. Preserve the operation ID and safe error
code when requesting help; do not include credentials or private audio.
