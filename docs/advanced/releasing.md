# Releasing OffGrid

Each public version identifies one source commit. Retry an unpublished draft
at its original tag. To distribute changes after publication, choose a new version.

## Normal release

1. Prepare the [version metadata](../reference/versioning.md) and write
   `docs/releases/release-notes-vX.Y.Z.md` on the candidate commit. Update the
   expected asset list in `.github/scripts/finalize-release.sh` if the package matrix changes.
2. Run `go test ./...`, the web/desktop checks, and
   `node scripts/release/test-finalize-release.mjs`. CI also runs `actionlint` on
   every active workflow.
3. After the commit passes hosted `ci.yml`, use its immutable tag `vX.Y.Z`.
   For a signed release, pushing the tag starts `release-unified.yml`. For an
   unsigned preview, include the words `Unsigned preview` in the tagged notes
   and dispatch the workflow with `version=vX.Y.Z` and `unsigned_preview=true`.
   The automatic tag run cannot select this channel. Both channels build desktop
   and CLI assets and call `docker-publish.yml` for Docker Hub. Container publication requires the
   `DOCKERHUB_TOKEN` repository secret with push access to
   `takuphilchan/offgrid-llm`.
4. Verify all 16 expected GitHub assets (14 packages and two desktop trust
   reports) and `checksums-vX.Y.Z.sha256`, plus
   the Linux AMD64 and ARM64 images under the exact Docker Hub `X.Y.Z` tag
   and the Linux AMD64 image under `X.Y.Z-gpu`.
   A GitHub release is not complete merely because its page is public.

The signed channel checks the Windows publisher and macOS signing and notarization.
The unsigned channel uploads inspection reports and requests a GitHub prerelease
with stable container aliases preserved. See [desktop distribution verification](../development/distribution-builds.md#public-release-credentials-and-gates).

The release finalizer checks every expected asset's uploaded state, nonzero
size, and GitHub SHA-256 digest before attaching the checksum file. Compare
the exact asset names listed in the [finalizer](../../.github/scripts/finalize-release.sh).

Before starting platform builders, the workflow resolves the draft with
`gh release view --json databaseId` and checks asset access by numeric release
ID. Drafts are not available through the REST `releases/tags/{tag}` endpoint;
a 404 there does **not** prove the release or its assets are missing. Asset
queries use the paginated `releases/{id}/assets` endpoint, including raw SHA-256
digests. CI exercises the actual workflow filters against empty drafts,
complete assets, pending digests, and access errors.

The container workflow builds AMD64 and ARM64 CPU images concurrently on
native GitHub-hosted runners, publishes resumable architecture tags, and joins
them into one multi-platform manifest with bounded registry-indexing retries.
The CUDA image is an independent AMD64 job. Every large build has a timeout,
so a stalled architecture cannot occupy a runner indefinitely. The GitHub
release finalizer depends on the reusable container workflow and verifies the
exact CPU and GPU tags again before publishing the release.

## Repairing an existing version

Check the GitHub release state first. The unified workflow refuses to replace
a published release. For a partial **draft**, dispatch `release-unified.yml`
with the original version and channel. A `release-build/vX.Y.Z` branch can
retry the signed channel. An unsigned preview needs the explicit manual
dispatch above on every retry. The workflow reuses eligible assets when the
draft's source and channel match. `rebuild_draft=true` permits discarding an
unpublished draft with missing or different source or channel markers.

The application source comes from the tag. To pick up a reviewed change to
the release automation, start a new run from that workflow revision. Rerunning
an old Actions attempt uses its original workflow.

For an unsigned preview, retry containers through the unified workflow with
`unsigned_preview=true`. It passes `promote_latest=false` to the reusable
container workflow. The direct container dispatch and repair-branch triggers
do not expose that switch.

For a signed release whose Docker Hub publication failed, push a branch named `release-container/vX.Y.Z`
from the reviewed workflow commit. `docker-publish.yml` checks out the existing
tagged application source; reviewed CPU or GPU Dockerfile repairs can come from
the repair branch. Already-published CPU and GPU tags are reused when their
platforms are complete. This path always publishes the exact `X.Y.Z` and
`X.Y.Z-gpu` tags. It updates `latest`, `latest-gpu`, and the minor-version
aliases only when `vX.Y.Z` is the repository's highest stable tag, so repairing
an older release cannot move those aliases backward.
Confirm both the multi-platform CPU tag and AMD64 GPU tag are pullable before
proceeding.

To deliberately rebuild already-published containers, dispatch
`docker-publish.yml` from the reviewed workflow revision on `main` with
`version=X.Y.Z`, `source_ref=vX.Y.Z`, `force_rebuild=true`, and
`publish_gpu=true`. The source tag must match the requested version. The
workflow applies reviewed Dockerfiles from the dispatch revision while keeping
the application source pinned to the immutable tag, then rebuilds both CPU
architectures, republishes their manifest, and rebuilds the NVIDIA AMD64 image.
This replaces the versioned Docker tags and, for the highest stable tag, their
latest/minor aliases. It does not move the Git tag or modify GitHub release
assets. Verify the CPU AMD64/ARM64 manifest, GPU AMD64 image, and source identity
after the run.

For a **signed draft** with completed exact-source CI and native trust checks,
the `release-finalize/vX.Y.Z` branch trigger can finish publication when only
checksums or notes are pending. It reads the notes and source revision from
the branch checkout, so use the tagged commit for that branch. It checks that
the tag exists, verifies the CPU and GPU containers and expected asset digests,
and uploads checksums and notes. It defaults to the signed channel and does
not independently check draft state, source equality, CI or native signatures.
If those checks are missing or the automation needs a fix, use the unified
workflow. [Finalize-only workflow](../../.github/workflows/release-finalize.yml)
