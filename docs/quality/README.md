# Quality and qualification

For published packages, start with the [v0.5.1 release notes](../releases/release-notes-v0.5.1.md). The [distribution guide](../development/distribution-builds.md) describes the checks for publishing another version. The [production-readiness gates](production-readiness.md) define the evidence for broader product claims.

The [0.5.1 local candidate record](evidence/release-0.5.1-local.md) records the Windows checks, failed attempts and gaps observed before publication.

All 19 CI checks passed on the tagged revision. The release run published the desktop packages, CLI bundles, trust reports, checksums and versioned container images. [CI results](https://github.com/takuphilchan/offgrid-llm/actions/runs/48089328477) · [Release run](https://github.com/takuphilchan/offgrid-llm/actions/runs/48110628205)

- [Hands-free device demo acceptance](hands-free-demo-acceptance.md) records the editor, browser, forecast and quote scenarios. Check the evidence for the operating system, model and input device you intend to demonstrate.
- Windows checks measured the [first startup animation turnaround](evidence/startup-entrance-2026-11-22.md#4-december-2026-windows-verification) and the [quick window's bounds while a dropdown was open](evidence/startup-entrance-2026-11-22.md#6-december-2026-compact-menu-verification). Both used hidden Electron windows and disposable profiles.
- Earlier records cover [native documents](evidence/native-documents-2026-10.md), [model-adaptive inference](evidence/model-adaptive-2026-10-16.md), and [release and quality checks](evidence/quality-stages-and-release-evidence.md). The [split manifest](evidence/reliability-split-manifest.json) preserves the source hashes for the historical reliability records. See [benchmarking](../advanced/benchmarking.md) and [performance](../advanced/PERFORMANCE.md) for measurement methods.

Keep three states distinct: implemented in source, automatically tested, and qualified on a real platform/model. A mock, compilation, Xvfb run, or checked OpenSpec task does not by itself establish installed-user readiness. Unrun checks remain unverified.

The [offline starter-kit correction record](evidence/offline-kit-corrections-2026-11-24.md)
covers speech adapters, safe USB imports and verified kit assembly, separating
automated results from the remaining language, clean-machine and physical-drive checks.

The [starter responsiveness record](evidence/starter-responsiveness-2026-11-26.md)
tracks chat/navigation, CLI, Auto voice, image-projector and multilingual Knowledge
corrections, the v6 USB readback and measured delays. Voice responsiveness remains
below the requested standard; physical Surface qualification remains open.

The [workspace completion audit](evidence/workspace-completion-audit-2026-11-01.md)
records the November presentation follow-up, v0.4.23 candidate and downloaded-package
checks, retained failures, and the remaining human/native qualification gates.

The [Talk and terminal entry record](evidence/talk-and-terminal-2026-11-04.md)
separates source and packaged Windows checks from physical microphone and
other-platform qualification.

For opt-in, disposable-folder real-model checks, see the [native-agent workflow fixtures](native-agent-workflows.md) and their [dated results](evidence/native-agent-execution-2026-10-25.md).
