# Version management

`VERSION` is the release version source. The Go binary receives it through
linker flags; Electron and React package metadata are updated together with
their npm lockfiles.

## Preparing a version

1. Choose an unused release version in `X.Y.Z` form. Write it in `VERSION` without a leading `v`.
2. Run:

   ```bash
   ./scripts/maintenance/update-version.sh
   ```

3. Review changes to `VERSION`, `apps/desktop/package.json`,
   `apps/desktop/package-lock.json`, `apps/web/package.json`, and
   `apps/web/package-lock.json`, along with the advertised P2P and MCP client
   versions in `internal/p2p/discovery.go` and `internal/agents/mcp_sdk.go`.
4. Write `docs/releases/release-notes-vX.Y.Z.md` for the selected version.
   For the unsigned channel, include the words `Unsigned preview` and describe
   the Windows and macOS signing status.
5. Run the [project checks](../../openspec/README.md#terminal-checks) and review
   the complete candidate. The release workflow requires a successful hosted
   CI run on the exact commit named by the immutable version tag.
   See [Releasing OffGrid](../advanced/releasing.md) for the channel and packaging steps.

The update script is idempotent. It updates package and protocol version
metadata, but does not rewrite generated UI assets. The Go executable's runtime
version is injected at build time.

## Build-time injection

```bash
version="$(cat VERSION)"
go build -trimpath -ldflags="-s -w -X main.Version=$version" -o offgrid ./cmd/offgrid
```

Container and unified release workflows inject the same value and include
source revision/build metadata. `offgrid version`, the root API response, and
the desktop About information should therefore identify the packaged artifact.

## Tags

- `edge` is the manually published development container label.
- Both signed releases and unsigned previews use Git tags in `vX.Y.Z` form.
  The selected workflow channel determines publisher verification and alias promotion.
- Versioned container tags are `X.Y.Z` for CPU and `X.Y.Z-gpu` for CUDA.
  The unified workflow allows promotion of `latest` and minor-version aliases for
  the highest version on the signed channel. Unsigned previews use versioned downloads.

Do not create a release tag merely to update `edge`. Release notes are
historical and keep their original version references.
