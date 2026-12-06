# Personalize OffGrid

The sidebar gear opens Settings directly. The separate three-dot menu contains
workspace status, Refresh and account actions; language and appearance live in
Settings rather than a second preferences menu.

In **Settings → Appearance**, choose System, Light or Dark. Below the mode
selector, choose separate light and dark palettes. The collection includes OffGrid,
Slate, Warm, Forest, High contrast, Catppuccin (Latte/Mocha), Tokyo Night
(Day/Night), Gruvbox, Solarized, Rosé Pine (Dawn/Main), Nord (dark), and Dracula
(Alucard/Dark): 12 families, 23 variants. They are OffGrid adaptations with
contrast adjustments, not endorsed upstream ports. Preview applies to the
current view; Apply remembers it. Select either saved-theme summary to open the
searchable chooser, use its Light/Dark tabs, then select a workspace preview.
Cancel or Escape restores the saved selection and returns focus to the summary.
Reset appearance
restores the original palettes, 100% text scale and system motion behavior. It
does not reset language, terminal preferences, conversations, models or grants.

Text size and Reduce motion save as soon as they change. Text size adjusts the
shared interface typography tokens. Browser/desktop zoom
remains available for full-page enlargement. Reduce motion can disable interface
animation even when the operating system allows it; the OS reduced-motion choice
is always respected.

Settings search includes direct links to language, appearance, text size, motion,
responses, voice, terminal, access and service details. The command palette also
opens language, appearance and text-size settings. For example,
`#/settings/text-size` opens and focuses text size. Existing read-only diagnostics
remain read-only.

Preferences apply to this browser/device. Chat response preferences retain their
connection scope; agent profiles keep their own settings. If storage is unavailable,
changes can work for the current session and a save warning appears. Matching
desktop builds also persist normalized appearance preferences and share palette
surfaces, cursor/selection and ANSI colors with the integrated terminal. Native
window backgrounds and Windows caption controls follow the saved palette.
Terminal font/cursor/scrollback preferences
remain separate. No terminal output or user data is sent to a model by these controls.

In **Settings → General**, choose from 29 interface languages. The 20 languages
in the **Preview** group have translations throughout the interface catalog and
await independent language review. Select a preview yourself to use it. Some
CLI output, service diagnostics and labels supplied by the operating system can
still appear in English. [Language coverage and review](../development/localization.md)

The in-app OffGrid mark follows the selected theme. Decorative dividers blend
with their containing surface; control borders, selected tabs and keyboard focus
remain separate. High contrast and system forced colors preserve stronger rules.
Forms and disclosures use headings and spacing; dividers are reserved for useful
row and toolbar boundaries. Native dropdowns retain keyboard selection and follow
text size and right-to-left layout.

Regional tags preserve Chinese scripts and Portuguese regions; date/number
formatting uses the selected language. Urdu, Persian and Hebrew use RTL layout.
No additional fonts are downloaded; glyph coverage uses installed system fallbacks.
Interface language does
not change an installed model's language capability or automatically select a
speech model. Human screen-reader, installed-platform and full visual-state
qualification remain separate from automated checks.

Maintainers should follow the [translation quality process](../development/localization.md)
before promoting preview packs. Theme sources and license notices are bundled in
`apps/desktop/theme-NOTICE.txt` and the web build's `theme-NOTICE.txt`.
