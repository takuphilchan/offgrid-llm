# Native localization and tray update — 30 November 2026

The owner approved keeping CLI prose in English for this update while closing app
translation gaps. Commands, flags, JSON, paths and raw process diagnostics retain
their original values.

## Changes

- Added native workflow, recovery and saved-file reopening catalogs for all 29
  selectable locales. Filled the 20-language reopening fallback gap.
- Localized portable installation, progress and accessible names, USB preference
  warnings, and known first-party startup/recovery guidance.
- Registered these catalogs in the existing translation checks: 1,835 messages per
  locale, with zero missing registered messages. This does not prove every possible
  runtime string is cataloged or that authored translations have native review.
- Added stronger 16/32-pixel tray assets and OS-theme selection independent of the
  app theme. Kept the existing vertically stacked mark.

## Validation

Evidence directory: `build/translation-audit-20261130`.

- Translation structure, completeness and shared-navigation consistency passed.
- Baseline rendered audit: 29 locales, 1,566 states, 90,277 elements, zero unresolved
  entries. This baseline preceded the native changes.
- New isolated browser harness exercised actual preload installation controls,
  progress and accessible labels for all 29 locales. Arabic screenshot inspected.
- Desktop suite: 359 tests, 355 passed, four opt-in skips, zero failures.
- TypeScript/Vite production build passed.
- OpenSpec strict validation passed. It checks documentation, not application behavior.
- Electron nativeImage verified 16-pixel and 32-pixel tray representations. Actual
  Windows tray screenshot inspection was unavailable: the computer-use inventory
  did not expose OffGrid or the taskbar, despite the installed processes running.

## Installed scope and remaining qualification

Only the tray patch was installed. Its receipt and rollback archive are under
`build/icon-balance-20261130/installed-tray`. The patch changed the tray function,
helper and four PNGs; 430 other archive files and 166 unpacked files were preserved.
The installed archive SHA-256 is
`a3927a691af5468c6132f39e76d458cae2c726cac665d5f158dafe401970c569`.

The translation changes are verified source changes, not installed application
qualification. They require normal packaging and installation. Independent native
language review remains pending. macOS/Linux visual qualification was not run.
No release, push or commit was performed for this increment.
