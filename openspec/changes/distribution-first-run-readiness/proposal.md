# Proposal

## Why

The packaging audit found remaining unsafe root installer behavior, incomplete CLI runtime discovery, delayed inference setup, uncertain publisher trust, and inconsistent hardware guidance. The user requested thorough implementation and installation of the new Windows app.

## What Changes

The 2026-11-24 starter-kit request additionally authorizes corrections to offline
media preparation and import: preserve existing models on conflicts, fail closed
on malformed manifests or missing files, and replace the incomplete bare-binary
USB builder with a verified complete-payload preparation path. This request does
not authorize installing over the user's application, publication or new model
downloads. Clean-machine and language qualification remain separate release gates.

- Apply verified downloads and ownership-preserving upgrade behavior to the root installer and archive helpers.
- Preserve and discover complete UI, speech, inference and execution payloads across installation paths.
- Make first-run inference preparation and CPU/GPU readiness visible; require an actual response before declaring readiness.
- Add explicit artifact trust verification and truthful signing status; retain unsigned local preview support without security bypasses.
- Correct hardware/platform requirements and simplify desktop download and manual upgrade guidance.
- Distinguish the local preview build from public 0.4.28, qualify its installer in isolation, then install it on this Windows machine with workspace preservation and startup/response verification.

The user subsequently authorized installation, commits and publication of the new version. Publisher credentials and other OS machines are external prerequisites if unavailable; their absence must remain visible, not be replaced with a claim of qualification. Publication must retain the existing release checks and source/artifact identity requirements.

On 2026-11-12 the user explicitly requested release without waiting for unavailable
credentials, superseding the earlier signed-only choice. Publish the new version through
an explicit unsigned-preview channel with truthful OS warnings, native trust
reports, complete assets and exact-source CI. Keep signed publication as the
default and leave signed/notarized qualification incomplete.

## Capabilities

### Portable starter-kit extension (authorized 2026-11-25)

The user approved running the complete Windows kit directly from USB with chat
history and settings on that USB, plus an optional verified copy onto a PC.
Extend the existing kit builder and desktop lifecycle: a top-level launcher,
prearranged model packages, portable defaults, isolated owned service, portable
preferences, and a native Install on this PC action. Preserve normal installed
desktop behavior and the existing two distribution-kit copies until a replacement
master passes testing. No public release, commit, or installed-user upgrade is
part of this extension. Initial acceptance is offline chat/speech using bundled
files, persistence after reopen/relocation, and an independently usable PC copy.

### New Capabilities

- `distribution-readiness`: complete runtime discovery, first-response readiness, artifact trust and installed build identity.

### Modified Capabilities

- `installer-entrypoint-compatibility`: all maintained installer paths verify payloads before use and preserve running work.

## Impact

### Starter-kit responsiveness corrections (authorized 2026-11-26)

Optimize the shared conversation path for resource-constrained CPUs, without a
single-machine preset. Measure cold startup, prompt processing, first visible
answer and completion separately; target under three seconds for warm short
conversation turns and retain measured misses. Correct Auto voice capture and
recovery and discovery of the bundled matching vision projectors. Preserve
conversation/tool authority, model quality choices, personal data and the current
immutable kit master. These corrections do not authorize a public release.

The user's first-reply correction also requires evaluating the reusable default
chat prefix during startup, rather than stopping preparation after model loading.
Use bounded prefix prefill, shared instructions and schemas, then measure a previously
unseen first message and update the connected kit with data preservation.

The user then selected a branded startup window that remains until the selected
model is prepared, with an explicit option to open the workspace meanwhile.
Connect the existing native/service and renderer preparation surfaces, improve
animation and messaging, preserve accessible recovery and avoid artificial delays.

The subsequent Surface Pro 6 report authorizes a deeper USB workflow correction:
reuse healthy preparation across navigation, align CLI chat/agent discovery with
desktop model capabilities, stabilize streamed-to-saved reply presentation, fix
Auto voice handoffs and repeated speech-runtime work, and include a verified
multilingual embedding model for offline Knowledge. Audit the catalogue badge,
chat, voice and navigation layouts at constrained window sizes and text scales.
Keep the current model quality choices unless a measured, documented comparison
justifies a change. Verify actual repeated workflows, timing stages and failure
recovery rather than accepting fixture success as a performance result. Update
the connected kit only after checks and preserve its clean recipient layout and
workspace. A stronger development host does not qualify the user's Surface.

Installers, release packaging/helpers, runtime discovery, first-run UI/API, setup documentation and isolated installation tests. Continue the completed installer-script-reliability work without rewriting its evidence. Preserve unrelated UI work and installed user state.
