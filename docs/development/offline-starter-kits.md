# Preparing the offline starter kits

The initial media profile is Windows x64, CPU inference and Whisper/Piper speech.
The ten 64 GB drives use the same master. The original distribution profile
requires explicit imports; the portable profile below runs directly from the
drive and creates its own USB workspace. Neither is proof of African-language
quality. Do not copy a personal workspace, tokens, recordings or conversation
history into a distribution master.

## Prepared inputs

### Optional Windows agent packs

The starter profile includes ordinary Chat and the built-in OffGrid Agent. Offer
Hermes and OpenClaw as separate, versioned ZIPs for people who need those tools.
Run-from-USB and PC installs can each use a pack. Extract its top-level
`hermes` or `openclaw` directory into `agent-runtimes` beside that copy of
`offgrid.exe`. For a portable kit the parent is
`application/resources/bin`. For an installed desktop it is `resources/bin`.
Add-ons installed after the master was built need to be installed separately
on the PC copy. Verify the SHA-256 for each ZIP against the distribution receipt.

Hermes carries its own Python, project source, pinned dependencies and upstream
install stamp. OpenClaw carries its own Node and locked modules. The packager
reads the upstream version and checks the completed ZIP before writing its digest.
Run `scripts/build/pack-windows-agent.py <agent> <staged-directory> <output>`
with Python 3.11 or newer. Keep personal provider profiles outside the staging tree.

Activate the chosen provider with `offgrid hermes install` or
`offgrid openclaw install`, then run the corresponding `test` command. Make the
first test from an isolated workspace. Hermes requires a model context of at
least 64,000 tokens. The starter's 4,096-token chat profile serves smaller
machines. Verify available memory and model context before offering Hermes on
that hardware.

Prepare one explicit source directory containing:

```text
prepared/
  application/                     complete unpacked Windows desktop build
    OffGrid LLM Desktop.exe
    resources/
      bin/                         service, document workers and CPU inference
        llama-server.exe           plus every required app-local DLL
        runtime-dependencies.json  from Windows runtime preparation
      speech-runtime/              complete verified Whisper/Piper runtime pack
      ...                          retain the rest of the desktop payload
  models/
    manifest.json                  existing PackageManifest models format
    selected-model.gguf
  speech/
    recognition/manifest.json      complete data-only Whisper package
    recognition/...
    voice/manifest.json            complete data-only Piper package
    voice/...
  licenses/                        selected model redistribution notices
  documents/                       optional reviewed demo material
```

The existing desktop packaging verifiers check UI, service identity, document,
speech, terminal, execution and computer payloads. The CPU inference directory
must already have passed `scripts/release/prepare-windows-runtime.ps1`; retain
its dependency manifest and actual DLLs. The builder verifies those digests and
the declared dependency closure. It does not compile/download missing assets or
execute native inference. OCR engine packaging does not include every OCR language.

For `models/manifest.json`, use the existing `models` array of `file_name`, `size`
and `sha256` entries. Every GGUF must be listed. Speech folders retain their
original model-package manifest and every declared artifact, including licenses.
Import validates the full model schema again. Digests identify selected bytes;
they do not independently establish publisher trust or redistribution permission.

Use a desktop build from the matching checkout. Maintainer Node/Go tools and
existing desktop build dependencies are required for its verification; recipients
do not need these tools to run the copied application. Review licenses before
selecting weights. The baseline kit does not bundle Qwen, Kokoro, Omnilingual
or other optional Python runtimes; those need their own complete runtime profile.

## Create and verify a master

```powershell
node scripts/build/create-usb-package.mjs --source D:/kit-prepared --output D:/kit-master-v1 --version 0.5.0
node scripts/build/create-usb-package.mjs --verify D:/kit-master-v1
```

Use the actual prepared app version. The Bash compatibility entry point accepts
the same flags. The old positional bare-binary builder is intentionally rejected:
it omitted essential runtimes and generated overwrite installers.

Output must be a new directory outside the source, with an existing parent.
Default maximum is 40,000,000,000 bytes, including a manifest reserve. Use
`--max-bytes` for a different explicit budget. Required files and available disk
space are checked first; each copied file is rehashed. `kit.json` is written last.
A failed copy can leave a partial directory without a valid completion manifest;
inspect it and choose a fresh output on retry. Existing masters are never merged
or replaced. Re-run `--verify` after every physical copy and retain the master
`kit.json` digest independently to detect manifest replacement as well as damage.

The included instructions copy the app into a new SSD folder and use the existing
Models import controls for weights. App data retains its normal location. Updates
use a fresh application folder and explicit model imports; conflicting installed
filenames are preserved. This is not a one-click installer or a transactional
whole-kit update. CLI `offgrid import` no longer restarts inference or selects a
model. A directory import reports individual failures even if other files succeeded.

## Portable Windows profile

Build the console-free launcher, then pass it explicitly to the maintained
builder with a desktop containing `portable-kit.cjs` and the matching service:

```powershell
go build -trimpath -ldflags '-H windowsgui' -o D:/kit-launcher/Start-OffGrid.exe ./tools/kit-launcher
node scripts/build/create-usb-package.mjs --source D:/kit-prepared --output D:/kit-portable-v2 --version 0.5.0 --portable-launcher D:/kit-launcher/Start-OffGrid.exe
node scripts/build/create-usb-package.mjs --verify D:/kit-portable-v2
```

Use the actual app version. The explicit marker enables executable-relative
startup, a separate desktop-owned loopback service, prearranged `.packages`
speech storage and lightweight defaults. `workspace` is created on first use.
Chats and portable UI preferences remain there when the path changes. Browser
cookies and native access grants are host scoped, never cloned into an install.
Normal desktop installations retain their existing behavior.

The startup screen stays visible while the selected model and shared chat prefix
are prepared. **Open workspace while preparing** provides early access without
restarting preparation. The same palette-matched entrance appears during native
connection and model loading, with reduced-motion support and a recovery action
if preparation fails. Startup time is separate from first-response latency;
loading a USB model can still take about a minute on the measured host.

Preparation belongs to the connected workspace. Leaving Chat and returning must
not cancel it or start it again. The service also retains a bounded preparation
receipt for the selected model process and exact conversation prefix; a process
restart invalidates that receipt. Sending a request still checks runtime health.

The current kit includes `multilingual-e5-small-f16.gguf` for Knowledge. Record
its role as `embedding` in the model manifest, so it cannot become the default
chat model. Retain its MIT licence, pinned upstream/conversion model cards and
provenance alongside the kit licences. The service uses mean pooling and the
E5 `query:`/`passage:` prefixes, including for non-English text, and bounds source
chunks for the model's 512-token input. Existing indexes created without that
pipeline require an explicit rebuild; source documents are preserved. Retrieval
checks in five languages do not qualify every African language or accent.

Current native speech packs can keep one verified Whisper Small worker and one
Piper voice worker available between conversational turns. Whisper retains model
weights but creates fresh recognition state for every recording. Workers use
private pipes, release after 30 seconds idle or detected memory pressure, and are
reaped on cancellation/shutdown. On Windows they belong to a service-owned job.
Continuous browser capture uses a 16 kHz Web Audio graph so it reaches the
resident recognizer. Windows packs also include a compiler-derived PE dependency
closure for both speech executables and their DLLs; a system-only PATH probe is
insufficient because the maker's PC may already have C++ runtimes installed.
The package and source hash must both declare the matching worker; copying only
the service executable does not enable this optimization. Voice latency remains
dependent on model computation and available memory, even after USB loading ends.

Kit 2 uses the local Windows pilot build `responsive-v7q-local`. The optional tic-tac-toe board follows the selected app palette and carries an in-progress round into model preparation. Users can also wait for automatic entry or open the workspace early.

From Home, **Add files** opens the local file picker and **Library** opens saved documents. **Models → Installed** shows local models even if discovery is unavailable. Activity remembers the visible search when switching between **Work** and **Schedules**.

In the updated PC preview, Auto Voice keeps **Stop Talk** directly below the voice indicator. **Chat** returns to the transcript while a reply finishes. **Stop Talk** ends voice and stops active work. The **Speaking** label appears once audio starts playing.

In **Settings → Models & responses**, custom instructions apply from the next chat message, including in an existing conversation with a selected agent. The agent keeps its role, tools and sampling settings. Temperature and top P apply to ordinary chat on supported runtimes. Interactive model preparation uses the same context size as an interactive chat.

A repaired volume can be readable while individual files have changed. For kit 2, retain the verified workspace backup and compare per-file hashes after repair. The changed Chromium settings log required recovery even after Windows reported the volume healthy. Close OffGrid before using Windows **Eject** and wait for confirmation before unplugging. Keep this drive in supervised use while its earlier read error remains unexplained. [Kit 2 audit and measured timings](../quality/evidence/starter-responsiveness-2026-11-26.md)

The starter profile uses a fixed 4096-token context. Load admission still checks
actual free memory; transient pressure must not silently shrink the context below
the foreground conversation's instruction budget. The Qwen3.5 HTTP adapter uses
one leading system message for its template, applying the same projection to
token counting and generation while preserving user/tool roles and canonical
history. This does not qualify model accuracy or tool-use ability.

The root launcher also accepts the complete kit in an `OFFGRID` child directory,
so drive recipients can open it directly from the drive root. To install, open
**File → Install on this PC** and choose a parent folder on the internal drive.
OffGrid shows the new `OffGrid` subfolder and checks available space before
pausing the running kit. Allow around 10 GB for a fresh starter kit and
additional space for the workspace and its temporary backup. A progress display
covers backup, copying, verification and restore. The installer publishes the
new folder after verification. A folder selection or copy error leaves the
USB available for retry. Open `Start OffGrid.exe` inside the completed PC copy
to work independently. Later chats and settings belong to the copy in use.

Schema-2 verification excludes mutable `workspace` and the PC installation
receipt, while still verifying every shipped payload file and rejecting other
unexpected files. Do not redistribute a used kit as a clean master: clear personal
state only through a separately authorized, reviewed process. FAT32 behavior,
changed drive letters, read-only/removed media and independent PC launch require
real isolated testing before claiming the portable experience is qualified.

For recipient drives, keep the root launcher, current start guide and one
`OFFGRID` folder. Retain current runtime/model dependencies, licence notices,
inventory and the user's workspace. Keep previous kit copies, update staging,
rollback files and engineering test reports in the maker's independent control
archive, outside the recipient drive. Preserve any older workspace data before
retiring a copy. If shipped documentation changes, regenerate the payload
inventory and verify the cleaned master and drive; do not remove files merely
because their versioned names or dependency directories look unfamiliar.

## Qualification before distribution

The Windows starter kit advertises an AVX2 CPU requirement. Set the build-process
variable `OFFGRID_SPEECH_CPU_VARIANT=avx2` when preparing its speech runtime to
retain that optimized build. General desktop builds default to the portable
baseline. The Windows AVX2 speech build also bundles digest-pinned OpenBLAS
0.3.33 for CPU encoder acceleration; no installation is required on the recipient's
PC. The speech pack records the CPU variant, BLAS digest and pinned encoder-reuse patch;
their build caches are separate. Changing the service alone cannot accelerate
an older unpatched Whisper executable. See the
[responsiveness measurements](../quality/evidence/starter-responsiveness-2026-11-26.md)
for the actual test configuration and limits.

1. On a disposable clean Windows machine with networking disabled, copy the
   exact master and complete a real model response, transcription and playback.
2. Test each advertised language separately for recognition, useful answers and
   intelligible speech with native speakers; include names, numbers, accents,
   code switching, silence and noisy recordings. Model language lists are not results.
3. Measure cold/warm response delays and memory with the complete pipeline running;
   test interruptions, device disconnect and recovery on physical speakers/headsets.
4. After the drives arrive, test full capacity and verify each kit's complete
   readback against the retained master. Do not treat a synthetic fixture as a
   certified language, clean-machine installation or physical drive test.

No current kit manifest claims any of these gates passed. Track evidence in the
[quality index](../quality/README.md), not by marking model downloads as ready.
