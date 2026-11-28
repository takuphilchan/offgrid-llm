# Starter responsiveness corrections — 2026-11-26

## November 28 · Local interface review

The default OffGrid primary button uses a charcoal fill and white label in light mode and a near-white fill and charcoal label in dark mode. Secondary actions use a tonal fill, utilities use an unfilled resting state and destructive confirmations use the palette’s red. The renderer, startup screen, native terminal and host-owned prompts share the color definitions. Keyboard focus, current selection, search fields and modal boundaries retain distinct cues. File rows, Settings fields and installed-model rows use spacing in place of repeated separators.

In the built Library, the browser sampled computed foreground and background colors from Add document, Ask using Knowledge and the Delete confirmation at rest and on hover. The minimum of 138 enabled button text samples across 23 shipped palette/mode pairs was 4.50185:1. In Solarized Light and Dracula Dark, the enabled Chat Send button matched Add document. Header and content edges matched on Library, Models, Activity and agent profiles at 1440, 768 and 360 CSS pixels. At 360 pixels, the Arabic action labels wrapped while the primary, secondary and overflow controls kept a common center line.

The file-to-Chat journeys used disposable documents and a draft. Opening a filename, reading the source, closing nested search and asking about one indexed document preserved the draft and scope. Revoking source access closed the reader. Settings search deferred voice metadata until the user chose the result. Returning to Installed Models refreshed inventory without fetching the discovery catalog, including in both speech categories. Returning to Discover refreshed its catalog.

Native Electron prompts ran against an isolated parent and profile in English light at 100% zoom and Arabic dark at 150%. The intended button received keyboard focus, Escape returned Cancel and all actions fit in the window. The maintained desktop dialog journey also launched the source app against a loopback fixture, used a temporary folder and terminal, checked command context in English and Arabic, and exercised the stop confirmation in English, German and Arabic at 100% and 200%. Cancel returned to the terminal with its scrollback intact. Explicit confirmation closed the test terminal. The fixture recorded zero service writes. Separate terminal display checks used the bundled renderer and a synthetic process bridge.

The final browser run against the production renderer passed 829 checks. One private-PDF scenario requires an explicitly supplied sample and was skipped. The isolated desktop suite passed 306 tests with four skips. During a concurrent run, a remembered-service test exceeded its 35 ms fixture window. The same test passed when the desktop suite ran separately. The native window journeys, web build, API schema check and translation check also passed.

This review ran from local storage. The Surface Pro 6, USB launch and live speech timings still require separate qualification. Kit 2 remains on the previously verified v7q payload pending recipient review.

## November 27 · Local Chat, Talk and model-library review

The desktop renderer, Go service and native Whisper worker were changed in the working tree. The physical kit remains on v7q pending review. The local reference machine is an Intel Core 7 240H with 16 logical CPUs and 16 GB RAM. Model runs used the existing kit weights on internal storage, disposable service and browser state, and a synthetic microphone. Measurements below concern this machine.

| Reference journey | Saved v7q | First worker test | Final local review |
| --- | ---: | ---: | ---: |
| End of recorded speech to first audible reply, turn 1 | 9.34 s | 7.84 s | 6.10 s |
| End of recorded speech to first audible reply, turn 2 | 10.39 s | 8.98 s | 5.50 s |
| Prepared Chat, first visible text across three short prompts | 1.28–1.54 s | 1.50–1.90 s | 1.01–1.38 s |

The recorded question had SHA-256 `673d84c31540e8f85e9968fa6cd007745c6e2ce7bd25cccecad78c05d31a0142`. Both voice turns transcribed the complete question and spoke the correct capital. With just the renderer and package-selection changes, the same recording took 9.18 and 10.39 s. Relaxing the independent four-thread clamps in Go and the native worker accounted for the larger measured change. An additional direct test ran the upstream JFK recording twice each at two, four, six and eight threads in mirrored order. All eight detected English and produced identical text. Four threads took 5.70–6.10 s and eight took 4.14–4.28 s. The new budget keeps four threads on an eight-logical-CPU machine. This study establishes no speedup on the 8 GB Surface.

The two candidate runs prepared Qwen3.5 2B in 16.77 and 8.80 s. First text after an image took 6.76 and 4.55 s, the image answer took 40.72 and 26.80 s, and the twelve-page PDF took 41.78 and 24.24 s. Both visual answers were correct. Both PDF answers contained the requested identifier plus unwanted explanation. CLI returned the city 4.10 and 3.40 s after submission. Five multilingual embedding queries found the seeded document. Both runs recorded zero browser exceptions and zero HTTP errors. Run-to-run variation includes host and filesystem cache conditions. An exploratory test initially omitted the adjacent document worker from the disposable service directory. The full comparison used the adjacent workers. A different synthesized recording from that exploratory run was excluded from the paired timings.

Talk reuses the voice inventory within one explicitly opened session and resolves a pinned speech package directly. The shared runtime still checks the selected package and owns its lease. First audible output still waits for the end-of-speech decision, transcription, reply generation and synthesis. Ordinary prepared Chat meets three seconds in these samples. Conversational voice and the post-image switch miss that target. A long PDF turn still made 38 session, 39 conversation and 38 input projection reads. Consolidating these reads requires preserving source-access withdrawal and reconnection semantics.

The voice screen now keeps Stop Talk at the trailing edge, leaves the microphone-responsive orb and status in the center and puts turn-specific controls at the bottom. Chat keeps a single history list on desktop and offers recent chats on smaller screens. Progress belongs to its answer. The composer and the space for response actions persist through completion. A reader can return to the current history item during generation. Model navigation uses text labels. Authentic provider marks appear on the corresponding model, engine or Hub search surface and load from the local bundle. [Hugging Face brand assets](https://huggingface.co/brand) · [Qwen](https://github.com/QwenLM) · [ggml](https://github.com/ggml-org) · [Ollama](https://github.com/ollama) · [vLLM](https://github.com/vllm-project)

The final production-renderer run passed 269 browser checks and skipped one opt-in case. Four separate populated-chat checks passed. With a 120-message history and 4× Chromium CPU throttling, 62 keystrokes had a 15 ms p95 input-to-next-frame time, zero scroll displacement and zero voice-inventory reads. The streaming test sampled 85 animation frames in an overflowing conversation. Exactly one assistant answer stayed visible, its words advanced in order, and its top edge and the editor each moved 0 CSS pixels through save. The standalone capture sampled 87 frames with the same result. This measures a controlled single-line answer. Rich media, long tables and a physical Surface display can behave differently. The native owner-configuration journey, audio, model and server Go suites also passed. Desktop reported 306 passed and four skipped. Visual review files are in `build/ui-craft/chat/` and `build/documentation-captures/`.

Eight additional long-stream scenarios exercised overlays in light and dark themes at 4× and 6× Chromium CPU throttling. Frame intervals at p95 ranged from 16.7 to 16.8 ms. Four Markdown worker tests passed, covering formatting and references, exact copy, parser startup failure, and a stalled worker. The stall fixture now starts with actual Markdown so the conversational plain-text path cannot bypass the failure being exercised. The opt-in canonical screenshot case also passed separately.

## November 27 · Workspace navigation, Library and offline model access

The v7p renderer gives the expanded desktop rail visible destination names and keeps the compact preference. Home opens the same file picker as Chat and links directly to the Library when available. Installed Models reads local inventory without opening the discovery catalog. A discovery outage has an inline retry on that view. Agent profiles can display before optional tool details finish. Settings opens diagnostics and desktop storage details in their owning sections.

Five regression checks failed against the saved v7n renderer and passed against v7p. They reproduced a catalog request on Installed Models, a malformed document preview replacing the Library with a page error, an empty Library disappearing during refresh, a Schedules tab missing from browser history, and unrelated diagnostics on the Settings path. The preview now contains its error, retains keyboard focus and returns to the document list. The independent Home picker test verified zero writes.

The 392 production-renderer browser checks used isolated API fixtures. Six screens were captured at 1280 × 800 in English light mode and 360 × 640 in Arabic dark mode. Home, Models, Library, Activity, agent profiles and Appearance fit those widths, with no horizontal page overflow or browser exceptions during capture. The screenshots are under `build/ui-craft/kit-workspace-journeys/`. The desktop rail, Settings search, model badges, download review, agent schedules, keyboard overlays and retained originals have additional interaction coverage. The UI build, OpenAPI schema check and translation inventory passed.

Another 65 production-renderer checks exercised streaming and Talk, including interrupted speech, a hung transcription and device loss. Six model-acquisition journeys passed against the fixture-tagged native service, including cancel, resume, repair and removal. The known-recording interruption test passed with the upstream sample played through the browser audio graph. The recordings and simulated device conditions establish functional behavior only.

On the renderer served from the updated USB, 62 keystrokes in a 120-message conversation under 4× CPU throttling took 14.6 ms at p95 to the next animation-frame callback. The reading position moved 0 pixels and the composer made zero unrelated voice-status reads. These are browser callback timings on the 16 GB Core 7.

The v7p USB completed automatic entry after 62.34 s and kept one preparation across three Settings round trips. Short text started in 1.78–2.24 s. The image answered correctly after 25.76 s. Immediately after the image, fresh text started in 5.12 s. Auto speech reached first audio in 24.15 s and 6.36 s. The PDF exposed the correct identifier after 47.98 s with additional words. CLI returned the correct city 4.16 s after submission. One client sample for each startup probe took about 30 s. The full payload and all 281 recipient files matched. This build is retained on the PC as the rollback for the touch pass.

### Touch and background work

On v7p, Quick Actions had a 40-pixel touch target, and refreshing while Schedules was open issued a request for the hidden work list. The v7q changes increase the touch target to at least 44 × 44 CSS pixels, keep keyboard focus around the Settings heading text, defer Activity history when entering through Schedules, and suspend its reads while hidden. Returning to Work retains the query and refreshes the visible list. Returning to an expanded list preserves its loaded rows. The bounded work-summary API and older job-list path each have a regression check. The production suite passed 420 tests and a separate four-case run covered both Activity protocols and measured the visible header, Home, composer, Library and Activity controls at 360 and 1368 pixels wide with touch emulation. The four cases subsequently passed three consecutive times. Hit testing at the center and four inner edges checked whether adjacent controls obstructed each measured target. Eleven Talk lifecycle tests passed in the isolated source harness. The desktop suite passed 306 tests with four skipped.

**Final kit 2 readback and live run.** All 1,325 payload files (9,168,259,983 bytes) matched the v7q master manifest `2424399a13f46e2b722fd765680ed3a5785ef5b72e543524677d8e8753efe1ac`. All 16 changed payload files plus the manifest passed unbuffered verification. All 281 recipient workspace files matched their pre-update backup after testing. The update retired 14 previous UI files, and the temporary test workspace was moved off the stick. No other kit was updated. The control records are under `C:/Users/phil/OffGrid-Kits/control/responsive-v7q/`.

The final USB run used the bundled service, renderer, models, CLI and speech workers on the 16 GB Core 7 240H with a disposable USB workspace. These samples are from one launch with uncontrolled OS caches. Preparation took 70.58 s. Across three Settings round trips, the client requested preparation once. First visible short text took 2.51, 2.48 and 2.08 s. The image took 27.07 s and text after the image took 5.43 s. The two recorded-input Auto turns took 23.46 and 12.71 s from end of input to first audio. CLI produced the correct city 4.51 s after submission. The PDF returned the right identifier after 46.66 s and added an explanation despite the requested answer format. Five Knowledge queries completed. No HTTP or browser errors were recorded, and the slowest health probe in this run was 25 ms. In the USB-served 120-message fixture with 4× CPU throttling, p95 input-to-next-frame was 15.4 ms and the reading position moved 0 pixels over 62 keystrokes.

The 8 GB Surface Pro 6, live microphone and speaker behavior, and first-time recipient usability still need physical evaluation. The kit remains a supervised pilot. The native launcher and installer payloads are byte-identical to the preceding renderer builds. The last end-to-end PC installation test ran on v7m.

## November 27 · Chat and Talk interaction on kit 2

The `responsive-v7n-local` renderer keeps Stop in the primary action position while an answer is running with an empty draft. A user can still dictate or type a correction. In Talk, **Chat** exits audio and shows the accepted turn in the same conversation. **Stop Talk** retains its cancellation behavior. Playback status now follows the audio player's start event. The meter uses a single transform animation with a reduced-motion alternative. The startup handoff removes the game's lettering before the workspace becomes visible underneath the fading backdrop.

The transcript places user bubbles at the trailing edge of the interface and sets the text direction from the message itself. Short replies retain keyboard-accessible Copy and Read aloud actions. Incoming text, Markdown and attachments share the transcript resize observer. Explicit conversation selection still positions it at the latest message even if both conversations have the same height.

| Production typing fixture | Input to next frame, p95 | Scroll change |
| --- | ---: | ---: |
| Previous PC master, two runs | 14.7 and 14.4 ms | 0 px |
| Updated PC master, two runs | 14.2 and 15.8 ms | 0 px |
| Updated assets read from kit 2 | 16.9 ms | 0 px |

Each run used 120 saved messages, 62 keystrokes, one browser worker, fixture API responses and 4× Chromium CPU throttling. The two PC builds ran in alternating order with the updated build repeated in the middle. Draft text, composer focus and message count survived every run. The numbers support comparable typing responsiveness on the two builds. An earlier development-server run alongside a second browser worker reached 270.6 ms at p95. These frame callbacks exclude physical keyboard, touchscreen and display latency.

Regression coverage includes delayed synthesis, returning to text without canceling or replaying a turn, small touch controls in both themes, a Swahili preparation failure, English content in an Arabic layout, screen transitions and reduced motion. The production build, API schema check, translation inventory and strict OpenSpec check passed. Some locale packs retain English fallback strings and native review is pending.

A further 193 checks passed against the production master with isolated API fixtures. These exercised workspace navigation, Models, Knowledge, Activity, agent profiles and Settings. Coverage included the Recommended badge beside model titles in English and Arabic at two widths and two text sizes, keyboard and forced-color navigation, draft preservation and recovery from unavailable sources. The fixture results cover individual flows. Hands-on usability for a first-time recipient, touchscreen performance and end-to-end qualification on an 8 GB laptop remain open.

A separate run read the production UI, service, models and speech runtimes from kit 2 with a disposable USB workspace. On the 16 GB Core 7 240H, desktop model preparation took 63.04 s. Three navigation round trips issued one preparation request. All three short text turns showed an answer within 1.81–1.98 s of sending. The Surface-size image took 25.39 s, a fresh text chat immediately after the image took 4.83 s, and the 12-page PDF took 40.69 s. The image answer was correct. The PDF answer included the correct identifier and added words despite the request for the code only. The two synthetic Auto turns reached first audio in 23.39 s and 6.32 s. The CLI took 13.10 s to prepare and 4.25 s after submission to name the correct city. No browser or HTTP errors were recorded. A physical Surface Pro 6 and live microphone were outside this run.

All 1,325 files in the updated USB payload matched the independent master manifest `60e62ef2a536735cb450cbacd9caf2005e6915c78c0722d8a4cddde250b5d080`. The 15 updated files and manifest also passed unbuffered readback. The updater removed 13 retired files. All 281 recipient workspace files matched the backup after qualification, and the disposable workspace was moved to the PC. The previous PC installation test used v7m. On the PC, control records are under `C:/Users/phil/OffGrid-Kits/control/responsive-v7n`.

## November 27 · Kit 2 repair and startup audit

Windows reported a dirty FAT32 volume and requested full repair for kit 2. An independent PC copy of all 281 workspace files (74,506,766 bytes) matched their original SHA-256 hashes. After Windows repaired the volume, one Chromium local-storage log grew from 51,453 to 1,081,344 bytes. Both versions were retained on the PC. The original contained 14 valid LevelDB log records ending at byte 51,453. The repaired file had the same prefix, 31 blocks with invalid records and no further checksum-valid records. Restoring the original log returned the entire workspace to the pre-repair hashes. The first complete application-payload read then encountered a Windows I/O error without a filename. A separate file-by-file pass read and verified all 1,325 original payload files. Its success cannot establish the cause of the earlier I/O error or the long-term reliability of this drive.

Both the saved chat/agent and knowledge-base databases passed SQLite quick checks. Of 49 saved tasks, 40 were complete, five were stopped, three had failed, and one still carried a running status in the disconnected snapshot. All three failures were image turns from November 26. Their recorded prompt counts were 4,648–4,711 tokens in a 4,096-token slot, even with short user messages. The existing pilot caps visual tokens for this projector. The disconnected snapshot cannot establish how the final running task ended. The knowledge base contained no saved document or import rows. The Windows application event check found no matching crash/hang report for the kit executables over the inspected three days, and the recipient workspace contained no minidumps.

The previous build recorded one 21.17-second HTTP health request during warm-up. Its poll took the model lifecycle lock, enumerated packages from disk twice and reset catalog load times. The resource monitor also held its readers behind OS sampling. The new build publishes process ownership at changes, reconciles loaded flags only when they change, and reads the last inventoried package count on health polls. Model listing and readiness retain live discovery. Code inspection establishes the blocking paths; the earlier log did not trace how much of that individual request each consumed.

Tic-tac-toe uses nine native buttons and the selected workspace palette. The packaged native-to-renderer tests preserved moves across navigation in three configurations, including Arabic at 200% zoom. The browser startup suite covered 29 locales and passed 35 cases. At 4× simulated CPU slowdown, 12 scripted DOM moves gave a 25.6 ms p95 to the next frame callback. A separate touch and keyboard check exercised the real controls. The board produced zero idle DOM mutations and zero external requests. The full renderer used 8 ms of task time in a 1.5 s idle sample. Forty-eight retained test boards added about 1.2 KB of JS heap and 17 DOM nodes per board. The local script is 7,636 bytes. These figures exclude Chromium process memory and physical touch-to-display latency.

The PC installer test supplied a throwing native picker and then retried through the actual File menu with a disposable folder choice. The installation completed in 92.7 s. With the source disconnected, the installed copy restored its synthetic chat, became model-ready in 10.19 s and answered a new factual question in 3.76 s. The install paused an active model preparation, which returned an expected cancellation (HTTP 499). The build also stops owned workers when USB preference persistence fails or stalls and offers recovery on exit. Successful cleanup and explicit save failure are both exercised in desktop tests.

### Physical kit result

Build `responsive-v7m-local` passed complete readback of 1,325 files (9,168,251,168 bytes). Unbuffered Windows reads verified the seven changed files and the manifest. The former radio asset was removed. All 281 recipient files still matched the pre-repair backup after the disposable test workspace was removed. Windows reported Healthy / OK and a clear dirty flag. Kit 2 is logged as a supervised pilot. The other nine kits were outside the update.

The first USB run reached model readiness in 62.30 s and recorded a 30 s client-side health timeout during preparation. The service log also has a roughly 31 s gap in both health and unrelated activity. The evidence cannot isolate the cause. The second run measured both the HTTP health and liveness endpoints, collected probe failures independently and exercised all workflows. Its 61 health samples had p95/max of 18/18 ms and its 61 liveness samples had p95/max of 19/20 ms. Neither endpoint timed out in that run. Retain both runs for comparison.

| USB journey on the 16 GB Core 7 laptop | Observed time |
| --- | ---: |
| Model and conversation prefix ready | 57.38 s |
| First visible text in three short prepared chats | 2.14 / 1.92 / 2.23 s |
| Completed replies for those three chats | 3.36 / 3.33 / 2.65 s |
| Correct answer for a 2736 × 1824 image | 25.17 s |
| Fresh text chat after the image | 4.93 s |
| Automatic voice, end of utterance to first audible response | 42.57 / 30.11 s |
| CLI preparation, then submitted prompt to correct city | 12.72 s + 4.21 s |
| 12-page PDF to answer | 46.47 s |

The completed run started with 3.84 GiB of physical memory available. The service reported emergency memory pressure during voice. The two transcription requests took 33.71 and 20.57 s; the following speech requests took 6.10 and 6.34 s. Previous pilot voice timings were 23.00 and 5.60 s under different memory pressure. This pilot misses the conversation target. A single USB benchmark cannot establish the relative effects of available memory, media and code changes. Three navigation round trips used one preparation, both automatic voice turns resumed listening, five knowledge queries completed, and the PDF returned the right identifier with extra wording. The completed journey recorded zero renderer errors and zero failed HTTP responses. The separate native installer test used an injected picker result and an intentional picker exception. Neither test used the recipient's microphone or chat content.

Current checks passed: `go test ./...` on Windows (CGO disabled), all 35 targeted Playwright cases, 306 desktop tests (four skipped), seven USB packaging tests, the web production build and strict OpenSpec validation. Vite still reports its existing large-chunk warning during production build and a public-JSON import warning during the development fixture run. Surface Pro 6 hardware, long-term media reliability and live multilingual speech quality remain unqualified.


User-authorized shared code/runtime corrections for the portable starter kits.
The prior immutable master and installed user workspace remain unchanged. This
record is not an i5 hardware qualification or a claim that all turns finish in
three seconds. Tests use disposable state and synthetic images/audio, never the
user's microphone.

## November 27 follow-up — startup appearance, typing and document answers

**Startup appearance.** Signal Hunt is a silent, optional FM dial. Four fictional field notes reward tuning. The game uses the app’s existing panel, well, text, secondary text and accent colors. The native loading page reads the saved desktop palette. Once the workspace initializes its theme, the startup overlay inherits it directly. Windows packaged handoff checks retained the station, note, focusable tuning control and brand position in light Slate, dark OffGrid and Arabic at 200% zoom. The palette regression checked all 23 supported palette/mode combinations across 12 named palettes. The final shared startup tests passed 35 cases, including retry, early entry, reduced motion and narrow/short layouts. These tests do not establish comprehension by first-time users or native-speaker review of the translations.

**Interaction cost.** A 4× CPU-throttled Chromium probe drove 50 changes through the real control. In one run the next animation-frame callback arrived in 16.8 ms at p50 and 18.6 ms at p95. The waveform changed 50 times during input and zero times during the following idle second. The four touch-tuned stations and keyboard tuning passed with zero external requests. This measures the renderer callback, without claiming physical touchscreen latency.

**Typing.** The same 120-message production fixture and 62-character draft triggered 11,532 storage reads for unrelated voice preferences on v7i, 7,688 with scoped notifications and transcript memoization on v7k, and zero with the final subscription-lifetime snapshot cache. In those particular runs the input-to-frame p95 values were 14.8, 24.4 and 17.9 ms respectively. Load and power heavily affected timing: an earlier low-battery v7i pass recorded 299 ms. No general speedup ratio follows from these samples. Every completed fixture retained all text, focus, message count and scroll position. Editing, clearing and resetting storage from a second browser tab propagated correctly.

**An actual failed answer.** Kit 2 on v7k took 69.06 s to answer the 12-page PDF and incorrectly asked for a task-history archive reference. It made 52 session-detail, 53 conversation-detail and 52 input-list reads during this one answer. The v7k workflow failure was preserved and withheld from the batch ledger. The replacement keeps the user’s question after the serialized evidence and distinguishes attached passages from tool catalogs and archived work in the tool descriptions. The source pins, permission checks and citation instructions still apply.

With the final service and packaged model on local disk, the revised app found two different identifiers placed on different pages in 13.72 and 10.24 s. On a third document, it returned the requested UNKNOWN in 10.03 s. Both positive answers added prose. The selected passage and the user-facing output format need independent scoring. The CPU host and three synthetic documents do not establish representative question or language accuracy.

**Verified kit 2.** The final local pilot build is `responsive-v7l-local`, manifest SHA-256 `5c872e643845283b6df9f30eb51decfc2e34ef45f966fec02b31aa72d9b3c5bf`. All 1,325 payload files (9,168,260,846 bytes) passed full readback. The 18 changed files including the manifest also passed unbuffered readback. All 240 recipient workspace files matched the independent backup; the disposable test workspace was removed after the run. The physical USB and the maker’s master match. The earlier island and superseded bundle assets are absent. Other drives were outside this update.

On the Core 7 240H / 16 GB host connected to power, the USB-backed UI reached chat readiness after 64.76 s. Short text first appeared in 2.04, 1.85, 1.91 s. Three navigation round trips triggered one preparation. Vision took 25.18 s and a new text conversation after the image took 5.15 s. CLI first city took 4.33 s after submission. End of synthetic utterance to audio took 23.00 and 5.60 s. The 12-page PDF yielded its correct identifier in 47.19 s. Its exact-format check was failed. The PDF turn made 34 session, 35 conversation and 34 input-list reads. These individual observations do not establish p95 latency. Recorded language retrieval covers five queries against one document, and the packaged UI ran in the automated browser with real USB services and weights. A separate packaged Electron run exercised native handoff, palette parity and recovery. Surface hardware, a live microphone, blind quality comparison and unassisted users remain open.

The final Windows Go suite passed with CGO disabled; the desktop suite passed 305 tests with four skips. The conversation, draft handoff and typing suites passed 49 tests with one skip. The focused final palette/startup/model-preparation suite passed 35 tests. TypeScript, production web build, API schema check and strict OpenSpec validation passed. The full PC installer was last qualified on v7h. No cloud parity or public release qualification is recorded.

## November 27 afternoon — PC installation and memory pressure

On Windows the native File menu recovered from a simulated folder-picker
exception and accepted a second selection. The subsequent backup, copy,
readback, restore and launch used the packaged application, real models and
disposable state. The older v7g installer completed the copy but its installed
app returned HTTP 503 before the first chat. The USB service reproduced the
same capacity failure with 2.99 GB available before launch. Neither run
produced a Windows crash dump.

With `responsive-v7h-local`, a 9.17 GB install from a local copy of the kit
completed in 241 seconds. The source folder was then renamed. The independently
installed Windows desktop became ready in 26.68 seconds, returned the saved
Ghana conversation containing *Accra*, and answered a fresh Kenya question with
*Nairobi* in 3.87 seconds from Send to the verified completed reply. The
controller supplied the folder-dialog result. Copy time measures this PC's
internal storage. The test installation's payload was subsequently removed.

The chat service can free an idle verified embedding worker when short on RAM
and remeasure capacity before admitting a model. An active embedding operation
keeps its worker. Knowledge checks the saved identity when it next needs to
reload. The estimate for a small model reserves at least 1 GiB plus model
weights and KV cache. Additional physical headroom scales with model size, and
the Windows commit check remains in force. Insufficient memory still produces
a capacity error without shrinking the requested conversation window.

Kit 2's 1,324 payload files (9,168,217,046 bytes) passed a full readback.
The updated executable and manifest also matched on an unbuffered media read.
All 240 recipient workspace files (57,398,139 bytes) matched the pre-update
backup again after the synthetic USB workspace was removed. The batch record
now identifies kit 2 and its matching master as `responsive-v7h-local`,
manifest SHA-256 `4cf87e5e5e451fbaabdb60cdfc7c6fbf79cb9d288855f79033a73620b09d08ff`.

The service, UI, Qwen3.5 2B Q4_K_M, projector, speech and embedding models,
and disposable data all ran from the physical USB. Browser automation ran on
the Core 7 240H development laptop with 16 GB installed and 4.28 GB available
before launch. The machine was on battery. Auto used synthesized English
microphone input and the actual bundled Whisper Small and Piper workers.

| Physical USB operation | Observed time |
| --- | ---: |
| Startup to selected model ready | 78.80 s |
| First short text, Send to first visible text / completed answer | 3.24 / 5.07 s |
| Next two short replies, first visible text | 2.88 / 2.97 s |
| Full-size image, first visible answer | 43.61 s |
| New text conversation immediately after image, first visible answer | 8.43 s |
| Auto voice, end of speech to first audio, first turn / repeat | 38.17 / 19.52 s |
| CLI preparation / submission to correct city | 21.84 / 5.81 s |
| 12-page PDF, Send to correct identifier from page 11 | 92.89 s |

Three navigation round trips generated one initial chat preparation request.
Both voice turns transcribed, answered and played. The Knowledge workflow
retrieved the expected document in English, French, Arabic, Swahili and
Portuguese. The packaged PDF reader accepted the file and chat returned
`MAPLE-618`. Two model evaluations followed the PDF submission and consumed
about 40 seconds combined. No captured HTTP or renderer errors occurred.
These results establish working delivery on this kit. Voice, images, documents
and continuous sub-three-second responses on a Surface remain open.

## November 27 midday — saved USB session and document delivery

Kit 2's saved inbox, control events and task snapshots recorded the following
local times. These are submission-to-settlement times. The desktop did not
retain per-token worker logs for this session.

| Input | Time | Total | Time recorded in model inference | Outcome |
| --- | --- | ---: | ---: | --- |
| Image | 12:04 | 139.70 s | 135.70 s | Completed, 101 output tokens |
| Short text | 12:09 | 25.47 s | 22.12 s | Completed, 14 output tokens |
| Short text | 12:32 | 6.63 s | 6.04 s | Completed, 14 output tokens |
| PDF | 12:38 | 43.48 s before stop | No model call | Two delivery deferrals with `attachment_context_limit` |

The PDF had 76,004 original bytes and 19,206 extracted text bytes. The
interactive 4,096-token configuration allowed 1,024 **bytes** to select an
excerpt after reserving 1,024 response tokens and 2,048 tokens of overhead.
The selector also counted the full page warning list, although the model saw a
summary. The service now estimates the excerpt budget in UTF-8 bytes, charges
the model-facing evidence and citations, and still checks the complete model
request against its context window. Source revisions, original bytes, page
warnings and permissions remain authoritative. Delivery verifies each attachment
once per preparation. Routine conversation reads and queue polls no longer run
the schema creation statements. Startup and migrations still install the schema.

Automatic inference threading now uses llama.cpp's CPU detection. On the
development host the runtime selected ten workers for ten physical cores and
sixteen logical processors. An explicit thread setting still takes precedence.

The intermediate v7f USB test reproduced another failure on battery power.
The first Auto transcription was canceled after 30.14 seconds. The HTTP
handler recorded `context canceled`, and no reply reached playback. A synthetic
desktop run had passed earlier. Auto now starts verifying and loading its
selected managed Whisper worker when microphone capture starts. Loading and
the first actual utterance share the package lease. The capture timeout allows
for cold storage after first use or idle expiry. Warm short recordings retain
their bounded timeout, and Stop still cancels the worker immediately. Starting
a worker does not mark it as having successfully transcribed speech.

In the intermediate run the fresh text chat after a full-size image needed
534 prompt tokens reevaluated, taking 5.67 seconds of model prompt processing.
This is a distinct cost from loading the weights. The USB's earlier saved
session does not contain this worker-level timing, so it cannot establish how
much of the 25.47-second historical text turn had the same cause.

## November 27 — CLI first reply and interface timing

The desktop and the terminal agent use different system instructions and tool
schemas. In a powered run on the Core 7 240H, the v7b terminal answered a short
question correctly in 21.37 seconds. Its worker spent 17.88 seconds processing
1,928 prompt tokens after submission.

Fresh terminal conversations now prepare the accessible, selected agent revision
using the same functions that assemble a real turn's system messages and tool
schemas. Preparation retains the existing model and reasoning settings. The
terminal accepts input during the wait. Profiles, permissions, source access and
available tools are resolved again for submission. A test compares the first
submitted request to the prepared messages and schemas and rejects another
actor's profile and an unknown revision before inference.

Two experimental preparations still caused a full re-evaluation. The first
omitted a system message containing the effective profile context. The second
omitted a tool-discovery schema that appears when the agent reaches its first
model step. With both differences corrected, a fresh worker prepared 1,908
tokens in advance, then evaluated 20 tokens in 0.27 seconds on the real request.
The cold preparation wait was 21.57 seconds. The correct answer appeared in the
terminal 3.37 seconds after submission. The benchmark measures both intervals
and checks the number of tokens processed after submission.

The production browser layout passed both 360 × 740 and 480 × 220 in all 29
interface languages. Eight streaming fixture runs across light and dark themes,
with 4× and 6× Chromium CPU throttling, measured 16.7–16.8 ms at the 95th
percentile for frame intervals. Opening the composer menu took 11–27 ms.
Across 40 measured Chat/Settings switches, navigation took 29.9 ms at the 95th
percentile, versus 30.3 ms on v6 in the same test. These browser checks used
controlled data, without competing model inference or physical USB writes.

The verified portable PC master is `responsive-v7e-local`, manifest SHA-256
`be4e1a036b39207df8e57d9496375e9c3cdd8a209643d76f08db3435c942aec1`.
It contains 1,324 payload files totaling 9,168,201,096 bytes. Kit 2 now matches
this master. After Windows repaired its FAT32 volume, the existing v6 payload
passed readback. A fresh PC backup captured all 204 current workspace files
(37,561,857 bytes), including two host files updated since the earlier backup.

On the Core 7 240H / 16 GB PC on AC power, using four inference threads and
the packaged model, service and UI from local storage, startup took 8.76 seconds.

| Workload | First visible answer or audio | Complete text |
| --- | ---: | ---: |
| First greeting | 0.99 s | 2.27 s |
| Immediate follow-up | 1.19 s | 2.50 s |
| Factual answer | 1.38 s | 1.66 s |
| 2,736 × 1,824 JPEG | 33.90 s | 33.90 s |
| First automatic voice turn, after speech ended | 6.65 s | — |
| Repeated voice turn, after speech ended | 5.38 s | — |

The already-resident model spent 17.82 seconds preparing the newly selected
agent. The first submitted CLI question evaluated 20 new prompt tokens, and
the correct city appeared 3.37 seconds after submission. Both Auto Talk
transcripts matched the spoken fixture and both answers named the correct city.
Three Chat navigation round trips triggered one preparation request in total.
Five multilingual Knowledge searches returned the imported document. The run
recorded zero application or HTTP errors. The packaged Electron stall and
close/reopen checks passed again. The PC reports are in
`OffGrid-Kits/control/responsive-v7e/qualification`.

### Kit 2 after Windows repair

The service, UI assets, models, speech runtimes and CLI ran directly from kit 2
on the Core 7 240H / 16 GB PC on AC power. The browser used a disposable profile
and the service wrote to a fresh workspace on the same FAT32 drive. Timing began
when the browser opened the workspace. The selected chat model was ready after
67.11 seconds. This was a new worker following file verification, with no
attempt to clear the operating system's file cache.

| USB workload | First visible answer or audio | Complete text |
| --- | ---: | ---: |
| First greeting after startup | 2.30 s | 3.79 s |
| Immediate follow-up | 2.15 s | 3.82 s |
| Factual answer | 1.87 s | 2.51 s |
| 2,736 × 1,824 JPEG, correct color | 35.50 s | 35.50 s |
| First automatic voice turn, after speech ended | 24.56 s | — |
| Repeated voice turn, after speech ended | 5.52 s | — |

Three Chat navigation round trips used one preparation request in total.
Both automatic voice turns recognized the spoken fixture and answered correctly.
The first transcription request took 20.48 seconds and the repeated request
took 2.01 seconds. CLI profile preparation took 17.80 seconds. The submitted
question evaluated 20 new tokens after 1,908 prepared tokens, and the correct
city appeared after 4.80 seconds. Five multilingual Knowledge searches retrieved
the imported document. The run reported zero application or HTTP errors.
Physical Surface Pro 6, microphone and native-speaker testing remain open.

All 1,324 payload files matched the master, and unbuffered readback verified the
39 changed files and manifest. The update retired 34 obsolete files. After the
test workspace was archived on the PC, all 204 recipient workspace files again
matched their backup. The drive root contained the kit, launcher, start page and
Windows volume information. Windows reported Healthy and a clean filesystem.
The PC activation record is `OffGrid-Kits/control/responsive-v7e/drive-02-final-result.json`.

## November 26 — Image failures, chat jitter and CLI preparation

The three failed image attempts saved on kit 2 all exceeded the 4,096-token
model window. One failed in a fresh conversation. The uploaded JPEG measured
2,736 × 1,824 pixels. A synthetic JPEG at those dimensions now exercises the
normal file picker and must produce a correct visual answer. The original small
fixture had missed this failure.

The local Qwen3.5 worker caps the token cost of encoding each image in a small
context. For the kit, the cap is 1,024 tokens per image. Original uploads stay
intact and the model still checks the complete prompt against its context limit.
A smaller experimental cap answered the color fixture faster. The runtime
recommends at least 1,024 visual tokens for locating details, so the kit uses
that value. Finer visual detail and multiple images still require qualification.
An image that exceeds the remaining context now gets a specific recovery message.

Chat retains identical snapshots across polls, rechecks idle conversations every
2.5 seconds, and refreshes immediately for local actions and completed runs.
An unchanged transcript produced zero scroll writes across two real browser
polls. Replacing a message after a source-access change updated the visible
answer even at the same conversation revision. Canonical input admission no
longer creates a temporary empty streaming bubble. Secondary pages wait 160 ms
before showing a loading indicator. The startup emblem has a CSS orbit that
stops for reduced motion and recovery. Interactive CLI chat starts preparing
the selected model while the recipient types. A real first CLI turn answered
correctly with the portable service and model.

The portable desktop previously serialized preferences on a three-second timer
and blocked the renderer on a synchronous USB write and filesystem flush.
Changes to drafts and settings now schedule a batched asynchronous save.
Periodic edits, shutdown and installation share an ordered writer. A packaged
Electron test held a file replacement open, typed a newer draft, verified the
latest bytes reached the workspace, observed zero idle writes, and closed and
reopened the app with the final edit restored.

The November 26 PC master was `responsive-v7b-local`, SHA-256
`bb70a336f429efb2be288628425b00600f405a916f3bd2b6a88d1102029ab574`,
with 1,324 files totaling 9,168,190,344 bytes. The complete service, renderer,
model and speech benchmark used this master on the Core 7 240H development PC
with four inference threads and disposable state. Startup took 21.49 seconds.

| Workload | First visible text or first audio | Complete text |
| --- | ---: | ---: |
| First greeting | 1.70 s | 3.00 s |
| Immediate follow-up | 2.14 s | 3.76 s |
| Factual answer | 2.28 s | 2.88 s |
| Full-size JPEG | 69.29 s | 69.30 s |
| First automatic voice reply after speech ended | 20.14 s | — |
| Repeated automatic voice reply after speech ended | 18.20 s | — |

The packaged run recorded one preparation request across three Chat navigation
round trips, five successful multilingual Knowledge queries, and zero application
or HTTP errors. Large-image and voice latency remain well above the target.
Native Surface timing is still open. Raw results and the native persistence
check are in `OffGrid-Kits/control/responsive-v7b/qualification` on the PC.

The full Go suite, service-client timeout/receipt test, web contract and type
checks, production build, desktop suite (304 passes, four optional skips), and
targeted browser tests ran. The route reload test twice missed its five-second
deadline on the Vite development server. All three route tests passed against
the built production assets, including recovery from a failed module load.

On reconnection Windows reported **Full Repair Needed** for kit 2 and confirmed
its FAT32 dirty flag. Readback verified the existing v6 payload and all 204
workspace files (35,490,524 bytes) were backed up and hash-checked on the PC.
The November 27 activation above records the repaired drive and subsequent USB tests.

## Kit 2 v6 navigation, conversation, voice and knowledge corrections

This section supersedes the historical v3–v5 activation records below. Kit 2 is
now `responsive-v6-local` (application version 0.4.33). The previous clean master
and a fresh full workspace backup remain on the PC. The USB still exposes only
`Start OffGrid.exe`, `START-HERE.html` and `OFFGRID`; Windows' hidden system folder
is retained. No old kit or update-staging directory remains on the drive.

The updated inventory is **1,324 files / 9,168,173,982 bytes**, with manifest
SHA-256 `78d9b574b8c7dd9f003158660de598c435740654f6e7236383f6d462add5fcfe`.
All payload files passed full readback. The 39 added/replaced files and manifest
also passed Windows unbuffered reads; 13 obsolete hashed UI assets were retired.
All **126 workspace files / 21,549,418 bytes** matched their pre-update hashes
after the real USB workflow test. Test state was isolated on the PC. The current
master is `C:/Users/phil/OffGrid-Kits/OFFGRID-0.4.33-responsive-v6-ready`, without
personal workspace data. Kit 1 and kits 3–10 have not received this update.

### Corrections and failure evidence

- Model preparation now belongs to the authenticated workspace, not the Chat
  route. Navigation retains the in-flight or completed preparation. The server
  also coalesces preparation and binds its bounded receipt to the model worker
  generation, context and prefix. Failed attempts and changed workers are not
  treated as ready. Three real Settings/Chat round trips issued one preparation
  request in total. Ready status no longer adds a persistent technical line
  above the composer.
- The final live answer stays visible until its saved message arrives, then
  appears exactly once. Routine provisional badges were removed. Failed or
  revoked output still disappears; true errors remain visible.
- Real immediate-follow-up testing found a separate 409 race: a delayed ordinary
  answer-incorporation event changed the conversation revision after the answer
  was visible. Unbound ordinary answers now incorporate atomically with their
  reply; focused-work decisions retain explicit incorporation and access checks.
  Empty optional profile defaults no longer trigger configuration writes on every
  message. Three immediate-turn regressions and actual packaged follow-ups pass.
- Conversation projection reads retry a concurrent revision conflict at most
  twice, rebuilding with actor/source checks each time. Persistent conflicts and
  denied access are not hidden. The final USB run had no HTTP errors.
- CLI agent admission now accepts the same positive chat capabilities as the
  desktop, including `llm` and `vlm`, and rejects explicit runtime unavailability,
  speech and embeddings. The real bundled CLI selected the kit's 2B model and
  reached profile confirmation; the test declined creation. This verifies the
  shared agent path used by the desktop terminal entries.
- Catalogue recommendations sit beside the heading and wrap without colliding
  with the title. English/Arabic, 1280/390 px, enlarged text and reduced-motion
  cases passed. Rendered catalogue, prepared Chat and Auto Talk captures were
  inspected. This is scoped layout coverage, not an exhaustive UI certification.

### Voice corrections and the remaining latency failure

Owned Whisper and Piper workers retain weights across consecutive turns, with
one ASR and one TTS lease, a 30-second idle deadline, and memory-pressure release.
Cancellation kills and reaps the owned worker; the next request recovers. Windows
job ownership closes children when the service exits. Whisper receives fresh
decoder/encoder state for every utterance: reusing that state changed repeated
recognition during testing and was rejected. Model weights, full audio context,
decoding policy and automatic language selection are preserved.

The real browser pipeline exposed another issue: its default 48 kHz capture
bypassed the resident 16 kHz worker and reloaded the CLI each turn. Continuous
capture now asks the audio graph for 16 kHz and emits mono PCM16. The final test
inspected the actual outgoing audio bytes, recognized both synthetic questions
exactly, played both answers and returned to Listening with one microphone
session. A complete terminal sentence can begin speech without waiting for the
saved-message handoff; unfinished decimals remain unsplit.

Portable speech verification now walks the actual Windows PE import closure,
ships the required compiler-matched MSVC DLLs and verifies their digests. The
native worker build initially omitted those DLLs; the candidate audit caught it
before activation. The final pack verifies 13 PE modules and refuses missing or
changed app-local dependencies even on a development PC with global runtimes.

**The user's sub-three-second voice target remains unmet.** On this host the
warm USB recognition request alone took 9.71 seconds and speech synthesis took
1.55 seconds. Retaining weights removes repeated loading; it does not eliminate
recognition computation. No smaller model, shorter audio context or reduced
decoding quality was substituted to pass the timing target. Native-speaker and
physical microphone/speaker testing remain open.

### Multilingual knowledge search

The kit now includes `multilingual-e5-small-f16.gguf`, 242,360,000 bytes, SHA-256
`6a5b2dfb958f98c851028f8c08424458249359ea921314be378f8b82088dcac1`, from
`hdrrayan/multilingual-e5-small-gguf` revision
`7cdbf977cc0d1b5091a9dc41cd62405e6d0ca9f8`. Upstream/conversion model cards,
provenance and the MIT license are shipped. A different Q8 conversion failed
runtime loading and was not included.

E5 uses the required `query:` / `passage:` prefixes, mean pooling and 384-dimensional
vectors. A versioned embedding-pipeline identity refuses old unprefixed indexes
without deleting sources. Users must explicitly rebuild an incompatible index.
The chunker keeps multilingual input within this model's context budget.

The real model test retrieved the correct document among five distractors for
English, French, Arabic, Swahili and Portuguese queries, using semantic retrieval
without lexical fallback. It also checked long Arabic input and preservation of
sources on an incompatible index. The separate actual-USB ingest/query run
verified package wiring and chat coexistence. These fixtures do not establish
accuracy across African languages, accents, topics or code switching.

### Actual v6 USB measurements

Source: `offgrid-responsiveness-nM3ah9/results.json`, copied with screenshots and
service logs into `C:/Users/phil/OffGrid-Kits/control/responsive-v6/usb-qualification`.
The service, web UI, runtime executables and weights ran from `E:/OFFGRID`.
Disposable workspace/browser state stayed on C:. The browser supplied a desktop
marker; this does not qualify native Electron window rendering. External network
proxies were directed to an unavailable local endpoint; a physically disconnected
clean Windows machine was not tested.

Host: Intel Core 7 240H, 16 GB RAM, 16 logical CPUs, about 6.2 GB initially free,
four CPU inference threads, no GPU, battery/Balanced power. **This is not the
user's Surface Pro 6 and does not establish its performance.**

| USB workload | First visible text | Complete answer |
| --- | ---: | ---: |
| First greeting after startup preparation | 1.79 s | 3.18 s |
| Immediate warm follow-up | 2.30 s | 3.92 s |
| Warm factual answer | 2.16 s | 2.82 s |
| Uploaded red square, correct answer | 3.24 s | 3.26 s |

Startup preparation took **36.79 seconds**, including 578 shared prefix tokens.
There was one preparation request across three navigation round trips.

| Automatic voice turn | End of utterance to text | End of utterance to first audio |
| --- | ---: | ---: |
| First | 19.16 s | 21.14 s |
| Repeated | 12.18 s | 14.05 s |

Both questions and replies were correct. One microphone session handled both
turns; actual audio playback completed and listening resumed. All four chat/image
turns, two voice turns, CLI model admission and five knowledge queries completed
with empty application and HTTP error lists. This demonstrates recovery and
functional continuity, **not acceptable voice responsiveness**.

### Verification for this follow-up

- Final `go test ./...` passed, including the full server suite (267.53 s) after
  the settlement/projection fixes. Targeted WSL race checks for speech/RAG/
  inference/CLI and preparation/delivery, and later race checks for immediate
  settlement, projection retry and focused-work decisions passed. Full Linux
  race/cross-platform CI was not run.
- API contract, TypeScript and web production build passed. Source-size,
  application/developer layouts, documentation and quality guards passed.
- Desktop/builder checks: 310 passed, four optional native checks skipped.
  The subsequent Windows speech-dependency suite passed all five cases.
- Browser preparation, canonical response handoff/access, immediate follow-up,
  recommendation layout and speech-delivery regressions passed. The final real
  AudioWorklet/lifetime suite passed 27 cases, with three optional fixture skips.
  Six earlier harness startup timeouts under competing test load passed on a
  single-worker rerun. An old assertion that hid completed text was replaced by
  a check that retains fresh text until exactly one saved answer appears.
- Real native workers reused one PID across three requests, preserved recognized
  text versus the CLI, and passed cancellation/reaping/recovery. Piper request
  times were 4.25/2.99/2.89 s; Whisper 10.92/9.67/9.37 s. These are component
  fixtures, separate from the browser timings above.
- The old revoked-input test assumed deferred incorporation even without work.
  It now creates focused held work and also verifies that revocation does not
  release its scheduler hold. The actual authority-bearing path remains tested.
- Extra `go vet ./...` found existing Windows unsafe-pointer warnings and two
  test-only Server mutex copies outside this change; it was not clean. An overly
  broad WSL race selection timed out while building a native-host fixture; the
  focused affected race checks subsequently passed. Neither is hidden as a pass.
- OpenSpec strict validation passed; structural validation is not runtime proof.

The final drive record and batch ledger identify the current master and preserve
prior records. Physical Surface, clean offline Windows, native-speaker/acoustic
quality and the voice latency target remain open. No commit, push, signed build
or public release was made by this follow-up.

### OpenSpec follow-up verification

| Dimension | Current scope and result |
| --- | --- |
| Completeness | Six of seven tasks 9.10–9.16 complete; 9.13 remains partial because voice latency fails the user's target. Earlier external gates remain open. |
| Correctness | Navigation/CLI/response continuity, voice/Knowledge wiring, atomic follow-up settlement and complete resident speech dependencies have regression and actual package evidence above. Surface performance and native-speaker/acoustic scenarios are not verified because those devices/reviewers were unavailable. |
| Coherence | Workspace-scoped readiness, canonical conversation fences, focused-work access, bounded speech ownership, explicit index rebuild and prior-master/workspace preservation follow the design. |

Implementation maps to `ModelPreparationProvider.tsx`,
`inference_prepare_cache.go`, `agent_interactive.go`,
`CanonicalResponsePreview.tsx`, `conversation_turn.go`,
`conversation_compatibility.go`, native speech workers and `embedding_profile.go`.
The immediate-answer test and read-retry tests cover the new transition rules;
the real USB harness covers their combined user workflow. This is verification
of the current follow-up, not requalification of every historical requirement.
Do not archive the change: resolve the measured voice latency miss and retain
the existing clean-machine, physical-device, language and release gates.

## Recipient-drive cleanup (v5 clean layout)

At the user's request, kit 2 now exposes only `Start OffGrid.exe`,
`START-HERE.html` and `OFFGRID` at the drive root. Windows' hidden
`System Volume Information` remains. Two obsolete kit copies, two update-staging
folders, the engineering receipt and eight historical test/build-note files
were removed from the recipient drive. Runtime dependencies, all current models
and speech packages, licences and the active workspace were retained.

The two older independent masters were reverified before retirement. All 103
files from the older portable workspace, including its host cache, and both
staging trees were copied and hash-verified in the computer's cleanup archive.
A fresh maintained backup of the active workspace also completed. Final complete
inventory comparison confirmed all **26 active workspace files unchanged**.

The cleaned kit passed full readback of **1,317 files / 8,924,526,870 bytes**.
Application and model records are byte-identical to the tested v5 package.
Changed metadata plus the root guide and launcher passed unbuffered physical
readback. Cleanup recovered **18,029,084,672 bytes**, leaving
**53,928,755,200 bytes free** on this drive. Seven maintained kit-builder tests
and the documentation check passed. This documentation/layout cleanup did not
rerun inference or change the application's performance qualification.

The updated master for subsequent kits is
`C:/Users/phil/OffGrid-Kits/OFFGRID-0.4.33-responsive-v5-clean-ready`, with manifest
SHA-256 `8b92244f60d3bf4d8cdb73cb279c8e343b62cfca57d6d72bbbfb04b31baa72d6`.
Its immutable application/model files use local NTFS hard links to the v5 master;
metadata is separately copied, and the USB contains independent file copies.
Do not edit ready-master payload files in place. The batch ledger points to this
clean master. Plans, backups, retired staging, readback results and the current
drive record are under `OffGrid-Kits/control/drive-02-cleanup-2026-11-26` on the
computer. Earlier records below retain their historical paths and identities.

## Continuous, refined startup presentation (responsive v5)

The user selected a branded loading screen until model readiness, with an
explicit **Open workspace while preparing** action. Native connection and
renderer preparation now share a monochrome emblem, measured spacing, a thin
indeterminate line and restrained motion. The entrance fades once into the
workspace; app/system reduced-motion settings remove animation and transition.
Slow healthy preparation keeps working without a misleading connection retry.
Failures expose a real preparation retry and early workspace access. Keyboard
entry transfers focus to the composer, and entering early preserves preparation.

The checked USB renderer was staged separately from the active kit, using the
unchanged v4 service, inference runtime and models on USB. Disposable service and
browser state were used. Evidence: `offgrid-responsiveness-vpGTtk` under Temp.
The loading screen remained visible until readiness at **59.13 s** and the
workspace became usable at **59.14 s**. Prefix preparation returned true with
578 tokens. First visible reply text took **1.07 s**, follow-ups **1.21/1.37 s**,
and the correct image answer **1.96 s**. Completion was 2.10/2.50/1.66/1.96 s.
All eight chat/image/synthetic-speech operations passed. First/repeated TTS took
5.83/1.22 s; Auto recognition took 15.94/2.34 s. Hardware and remaining speech
and older-i5 limits below still apply; this is presentation work, not a new
performance guarantee.

Checks passed: API contract check, TypeScript/build, **36** startup/preparation/
canonical-speech browser cases and **303** desktop tests (four optional native
cases skipped). Layout coverage includes light/dark, Arabic, narrow/short windows,
all 29 startup locale fallbacks, keyboard focus, failure/retry, early entry and
reduced motion. Captures are under `build/ui-craft/startup-v5`.
The actual repacked Electron application also passed in a hidden disposable kit
copy (`offgrid-startup-native-v5-VMigX2` under Temp): packaged identity, loading
screen, model-ready reveal, enabled composer, no page errors and isolated state.
An initial capture attempted before a compositor frame failed with
`UnknownVizError`; capturing the rendered preparation screen passed. Native
controls, microphone and speaker were not exercised.

The new ASAR preserves entry membership, unpack flags and all unchanged bytes;
the four intended native startup assets match source. Bundled UI matches the
checked build, and presentation/service/compatibility verifiers passed. The v5
master is separate from the immutable v4 master.

Kit 2 is now `responsive-v5-local`. All **1,325 payload files / 8,924,564,479
bytes** passed full USB readback; all **24 changed files** also passed Windows
unbuffered physical readback. Twelve retired hashed UI assets were moved outside
the active kit into the reversible update backup. The maintained workspace
backup passed, and the live workspace inventory remained byte-identical.
The clean master is `C:/Users/phil/OffGrid-Kits/OFFGRID-0.4.33-responsive-v5-ready`;
manifest SHA-256
`a8daae9a93e5b1a1e9e2a5c6dde81742b9a8468e781dfc43fd50b6e4b6335553`.
The v4 clean master is retained. Update, backup, full/physical verification and
final records are under `OffGrid-Kits/control/responsive-v5`; the batch ledger
and kit receipt identify v5. Other physical kits were not updated in this step.

## Corrected first-reply warm-up (responsive v4)

This supersedes the v3 **6.06-second first reply** below. Loading alone left
602 prompt tokens to process after Send. Startup now prepares the shared default
foreground instructions and tool schemas through the same request projection,
under ordinary local model admission. A formatter-only random boundary identifies
the start of user content and is removed before inference. The pinned runtime
samples one token even for `n_predict:0`; the implementation explicitly limits
the probe to one token and discards it. No fake conversation, saved answer, tool
execution or broader permission is created. Preparation failures remain visible
and retryable, and cancellation reaches the runtime. The API distinguishes
`prefix_prepared` and `prefix_tokens` from model loading.

The final candidate service was staged on kit 2, using its existing USB runtime,
weights and renderer. Its renderer matches the checked web build; only the new
API documentation in a source map differs from the previous package. The same
isolated desktop-marker benchmark, CPU-only four-thread 2B configuration and
host recorded in this report were used. No other tests ran during inference. Evidence:
`offgrid-responsiveness-SLe6ry` under Temp; local-disk comparison:
`offgrid-responsiveness-WdSDkU`.

| USB workload after corrected warm-up | First visible text | Complete answer |
| --- | ---: | ---: |
| First greeting, unseen during preparation | **1.00 s** | **2.30 s** |
| Follow-up | 1.34 s | 2.37 s |
| Factual answer | 1.36 s | 1.64 s |
| Uploaded red square, correct answer | 1.77 s | 1.77 s |

UI opening to prepared state took **58.37 s**, including USB loading and prefix
evaluation. The runtime evaluated **578 prefix tokens in 4.95 s** at startup;
the first real message then evaluated only **24 tokens in 0.265 s**, reusing the
entire prepared prefix. The local-disk run gave 1.02 s to first text. These are
first-text measurements, not a guarantee of equal timings for every message.
Custom instructions, history, attachments, competing requests and runtime
eviction can require additional work. This is still not older-i5 qualification.

All four chat/image and four synthetic speech operations completed without
errors. First/repeated TTS was 6.32/1.14 s and Auto recognition 15.68/2.32 s.
Speech startup remains separate; no sub-three-second spoken round trip is claimed.

Checks passed: full `go test ./...`, targeted final server/inference regressions,
WSL race checks for prefix preparation and API admission, API generation/check,
web TypeScript/build and nine preparation/canonical-speech browser cases. New
regressions cover actual request projection, the one-token limit, missing or
duplicate template boundaries, malformed/runtime failure responses, no prompt
leakage, pre-cancelled and in-flight cancellation, and preparation authorization.
No native microphone/speaker, clean Windows or cross-platform qualification was
performed for this correction.

Kit 2 was updated to `responsive-v4-local` after the measurements. All **1,324
payload files / 8,924,537,427 bytes** passed full readback, and all seven changed
files passed Windows unbuffered physical reads. The maintained backup completed;
the live USB workspace was not replaced and its complete file inventory remained
byte-identical. Prior changed files are retained outside the active kit, and the
previous clean v3 master remains intact. The new clean master is
`C:/Users/phil/OffGrid-Kits/OFFGRID-0.4.33-responsive-v4-ready`, with manifest
SHA-256 `d7f69251a4af4c6af83e5cf38f3c27be69f32c4de8545359e8fa6ed367707560`.
Control records are in `OffGrid-Kits/control/responsive-v4`, including the
workspace backup, update plan, full and physical readbacks, and final result.
The user's subsequent startup-presentation request is a separate follow-up below.

## Reproduced causes and changes

- The bundled Qwen3.5 2B runtime generated hidden reasoning by default. A four-
  thread direct-runtime greeting exhausted 128 tokens in 5.64 seconds without
  visible answer text; non-thinking follow-ups returned a short answer in
  0.91–0.97 seconds. The foreground service now sets `enable_thinking:false` in
  the owned template projection for both counting and generation. Work runs
  preserve their prior reasoning policy, and the control is not public JSON.
- Foreground replies repeated workflow instructions and offered planning/history
  schemas without corresponding state. The prompt is shorter; fresh foreground
  replies retain discovery/coordination but omit inapplicable work schemas.
  Existing plan/archive/step state restores its schemas. Dispatch authority and
  complete-response validation remain unchanged.
- Newly accepted input waited for a one-second background throttle; clients also
  waited for polling after completion. Coalesced delivery notifications bypass
  only the idle throttle. Brief admission polling and terminal stream refresh
  reduce interactive latency without accelerating idle polling.
- Speech switched a single package lease on every ASR/TTS change, rehashing whole
  model files. Two native CLI leases now survive short alternating turns; no two
  model worker processes are retained. Other architectures still unload before
  switching. Errors, idle expiry and shutdown release the leases.
- Whisper's omitted language option selected English, rather than automatic
  multilingual recognition. The adapter now passes `-l auto` when unspecified.
- A late recorder phase could overwrite thinking, re-arm fallback capture and
  cancel pending spoken output. Synchronous Talk state and re-arm eligibility
  protect the accepted utterance. Capture starvation and transcription deadlines
  terminate recoverably and reject late results.
- Canonical conversation previously waited for the committed answer before
  synthesizing any speech. Source-bound, explicitly permitted text previews now
  feed the existing bounded sentence queue. Repeated snapshots do not replay
  audio; withdrawal stops playback. Source-restricted answers remain buffered.
- The startup prewarm flag was overridden by the default fast-switch setting.
  The dedicated flag now controls speculative startup reads independently,
  avoiding unwanted model I/O on portable media. Its regression covers both
  values of each setting; normal prewarm-enabled startup remains available.
- The kit's model-specific Qwen projectors were present but not discovered.
  Exact 2B/4B companion names are now associated, preserving invalid-receipt,
  missing-file and different-size rejection. A real uploaded red-square image
  was recognized correctly through the application.

## Pinned Whisper runtime correction

Upstream revision `51c6961c7b64b406833f4b6a4a20e67142f69225` encodes the first
window for language detection and encodes it again for transcription. The
`language-encoder-reuse-v1` patch opts in only for the owned CLI child, reuses
the same first window at zero offset/default audio context, preserves cancellation
and leaves decoding, beam settings, language detection and subsequent windows
intact. Unknown source bytes are rejected and cache/build paths are versioned.
Legacy runtime packs remain readable; new preparation records the patch identity.
The explicit build-process option `OFFGRID_SPEECH_CPU_VARIANT=avx2` preserves
the starter kit's advertised instruction-set floor. It does not change the
general desktop build's portable baseline or compile for the maintainer's CPU.

Original `src/whisper.cpp` SHA-256:
`dc8b2b8f124544919117df55f2c0e946577a460eb9b53ae81daa426a6be61c63`.
Patched source SHA-256:
`936f623a522a7a591888deb927641539fcf853f39afcb48498e6813853fd3caa`.

## Reproduction and qualification boundary

`node scripts/test/test-starter-responsiveness.mjs <built-service> <portable-kit> 4`
uses a fresh loopback service and browser profile, records visible response and
completion separately, uploads a synthetic image and alternates TTS/ASR. Model
weights are read from the supplied kit. Cold means a new model worker, not an
empty OS disk cache. Thread restriction does not emulate an older CPU's memory
bandwidth or power limits.

`node scripts/test/test-whisper-language-cache.mjs <patched-whisper-cli> <model> <known-wav>`
compares exact language/transcript/timestamps with reuse off/on for automatic
language, explicit English, nonzero offset and repeated audio spanning multiple
encoder windows. English fixture equivalence is not native-speaker qualification
of African languages.

Optional fourth and fifth arguments to the app benchmark select a Whisper
directory and UI directory. The final candidate runs use the actual bundled
service, UI, native runtimes and models. The thread argument restricts chat;
Whisper independently uses up to four available logical CPUs.

## Initial candidate results (before further OpenBLAS optimization)

Windows host: Intel Core 7 240H, 16 logical CPUs, 16.87 GB physical RAM. CPU-only
Qwen3.5-2B-Q4_K_M, 4096-token context, prewarm requested off. A later check found
that fast-switch mode overrode that flag; the final build fixes this. The four-thread run
started with 5.63 GB free RAM. Battery was discharging during the final checks.
These are local measurements, not an older i5 qualification.

| Candidate workload | Chat threads | First visible text | Complete answer |
| --- | ---: | ---: | ---: |
| Cold worker greeting | 4 | 17.34 s | 19.81 s |
| Warm follow-up | 4 | 2.03 s | 3.07 s |
| Warm factual answer | 4 | 2.03 s | 2.65 s |
| Uploaded red square, correct answer | 4 | 3.17 s | 3.18 s |
| Cold worker greeting | 2 | 25.13 s | 27.47 s |
| Warm follow-up | 2 | 3.05 s | 4.71 s |
| Warm factual answer | 2 | 3.13 s | 3.95 s |
| Uploaded red square, correct answer | 2 | 4.61 s | 4.61 s |

The four-thread run measured first TTS at 8.03 s, repeated TTS at 2.69 s,
and automatic Whisper Small recognition at 8.99/8.45 s for approximately
4.5-second synthetic English clips. The second run measured TTS at 2.82/2.53 s
and recognition at 8.37/8.11 s. Speech used four threads in both runs.
No empty replies, transcript errors, projector failures or browser exceptions
occurred in these scenarios.

Earlier in this session, the first trial measured a 10.88 s cold first text,
1.94–2.00 s warm first text, 1.21 s warm TTS and 7.11 s recognition. Later raw
runtime speeds varied substantially; do not infer a uniform speedup by comparing
unmatched runs. The sampled initial prompt shrank from 842 to 602 tokens, but
final four-thread prefill still took 10.93 s on this host.

For the controlled Whisper off/on comparison, all four cases retained exact
language, transcript and segment timestamps. Automatic language fell from
33.05 to 17.48 s and multi-window audio from 59.99 to 44.02 s. Explicit English
17.63/17.33 s and nonzero offset 32.23/32.09 s correctly did not benefit from
the guarded reuse. These timings came from the slower portion of the session;
the mechanism removes one encoder pass, not a fixed number of seconds.

Raw local evidence:

- Final four-thread app: `offgrid-responsiveness-XgqUaA` under the user's Temp.
- Two-thread chat stress: `offgrid-responsiveness-zCUg6S` under Temp.
- Earlier trial: `offgrid-responsiveness-bwEjZB` under Temp.
- Whisper equality comparison: `whisper-language-cache-check-zcbJrP` under Temp.

The target is **not met for cold starts, automatic speech, or every warm turn on
the two-thread constraint**. The corrected candidate is not a promise of
sub-three-second spoken conversation. Further performance qualification needs
actual lower-end hardware and representative multilingual audio. Do not silently
substitute smaller recognition models or reduced audio context to claim this
target without language-quality evidence.

## Verification

- `go test ./...`: passed. Affected audio/server/agents/inference/models suites
  passed again after the final Go changes.
- Targeted `go test -race` in WSL with Go 1.26.6: passed for native speech leases,
  Whisper/Piper execution, foreground policy, shared count/stream projection,
  delivery notification and projector cases. The full Linux race suite was not run.
- Web `api:check`, `check`, `build`: passed. Existing Vite asset/chunk warnings
  remain; no compilation errors.
- Final selected browser suite: **128 passed, 6 skipped** across canonical
  conversation/speech, Talk steering/lifetime/real AudioWorklet and playback.
  Skips require optional recorded-audio/native fixtures or documentation capture.
  The reproduced fallback race was corrected; its steering/lifetime suite also
  passed 48 repeated checks. An earlier full run had one dictation fixture timing
  failure; that scenario passed three repeats and the final suite.
- Desktop suite: **303 passed, 4 optional native checks skipped**.
- Actual candidate assembly passed the maintained desktop/runtime/model checks
  and full inventory readback. No code/model download was needed for these tests.
- OpenSpec strict validation passed; it validates documents, not model quality.

No physical microphone/speaker echo test, African native-speaker review, clean
Windows machine, full cross-platform CI or signed public release was performed.

## OpenSpec verification scope

Using change `distribution-first-run-readiness`, section 9. The new responsive
conversation requirement maps to foreground inference/catalog/delivery changes,
Auto capture and speech ownership regressions, and projector registry fixtures
plus real image requests. The design's source checks, explicit selection,
count/generation consistency, private control and previous-master preservation
remain in place. Source implementation and scenario coverage are verified within
the checks listed above. Universal latency and language quality remain unverified.
Earlier installer/release requirements were not requalified by this follow-up;
their existing incomplete tasks remain open. Do not archive the whole change.

## Further optimization requested by the user

CPU flash attention was tested and rejected: the paired English runs were
17.43–18.84 s without it and 21.23–21.93 s with it on that measurement pass.
No reduced audio context, beam size, precision or smaller model was substituted.

The pinned Whisper build supports [CPU encoder acceleration through OpenBLAS](https://github.com/ggml-org/whisper.cpp/blob/51c6961c7b64b406833f4b6a4a20e67142f69225/README.md#blas-cpu-support-via-openblas).
The Windows starter build now bundles the official OpenBLAS 0.3.33 x64 package,
SHA-256 `7ad797ef0c9a5c42e28903bf726eaaaade307dafe187ff0e923d90cd4002780c`,
with its BSD license. Its DLL imports only KERNEL32 and msvcrt; the existing
app-local MSVC dependencies remain bundled for Whisper itself.

Contemporaneous four-thread comparisons, same Whisper Small weights and settings:

| Synthetic clip | Previous runtime | OpenBLAS | Exact transcript/language/timestamps |
| --- | ---: | ---: | --- |
| English, repeated pairs | 3.87 / 3.63 s | 2.35 / 2.32 s | Equal |
| French | 3.82 s | 2.56 s | Equal |
| Arabic | 4.08 s | 2.78 s | Equal |
| Swahili | 3.93 s | 2.60 s | Equal |
| Portuguese | 3.79 s | 2.45 s | Equal |

This is roughly 30–40% less recognition time in these comparisons. Equality
preserves the existing model's mistakes too: the Arabic and Swahili synthetic
transcripts contain errors. It is not language-quality certification.
Power/runtime conditions varied across the session; compare paired results,
not these absolute times against earlier slow-host samples.

Reproduce the multilingual comparison using
`node scripts/test/test-whisper-runtime-variants.mjs KIT BASELINE_WHISPER CANDIDATE_WHISPER`.
Raw results are in Temp directories `offgrid-whisper-blas-q5lhB8` and
`offgrid-blas-languages-LeCFTT`.

The subsequent FAT32 backup failure was reproduced and corrected through
root-relative identity observation; no identity check was removed. The explicit
fresh removable-volume backup/restore test and equal-metadata replacement test
passed, as did the full storage suite. The final speech-preview access-denial
case also passed (four canonical-speech cases), and web build and desktop tests
passed again after these additions. USB activation and final measurements are
recorded separately after readback and workspace transfer.

## Direct USB measurements before the final prewarm correction

The OpenBLAS candidate was run from kit 2's FAT32 USB with fresh disposable
service/browser state, four chat threads and the bundled 2B model. Raw evidence:
`offgrid-responsiveness-UKi8dx` under Temp. No errors occurred.

| Workload | First visible text | Complete answer |
| --- | ---: | ---: |
| Cold worker greeting | 55.00 s | 56.04 s |
| Warm follow-up | 1.11 s | 1.90 s |
| Warm factual answer | 1.32 s | 1.61 s |
| Uploaded red square, correct answer | 1.94 s | 1.95 s |

First TTS took 5.66 s and repeated TTS 1.13 s. First automatic recognition took
15.77 s and repeated recognition 2.36 s. These component measurements do not
establish a sub-three-second complete spoken round trip. Model loading alone
took about 45.7 s on the USB. The final prewarm correction removes unintended
speculative I/O, but does not remove the physical cost of reading model weights.

## Selected-model preparation at desktop startup

The user's follow-up requested moving cold model loading before the first
message. The desktop Chat view now calls the existing `/v1/inference/prepare`
contract when supported, for its selected local GGUF only. A preparation status
keeps drafts and navigation available while holding new message/Talk submission.
Retry, cancelled observers and changed selections retain draft/identity fencing.
Browser-only clients and older services keep their existing on-demand behavior.

The request uses chat authorization and the existing scheduler/memory gates.
It creates no conversation and performs no generation or tools. A previously
lost local-runtime-only flag is now retained in shared preparation, with distinct
in-flight groups for different acquisition policies, preventing implicit downloads.
This does not preload the speech models or guarantee prompt-processing speed.

The final `go test ./...`, API generation/check, TypeScript/build and 22 selected
browser checks passed after this addition. Those browser checks cover startup,
preparation/draft/retry/selection behavior and canonical speech. The retry fixture
initially used the wrong button label; correcting it to the actual "Try again"
label produced the passing final run.

The targeted WSL Go 1.26.6 race checks also passed for shared preparation,
local-runtime policy, cancellation and the prewarm setting. After the final
selection guard, all nine preparation/canonical-speech browser cases passed
again. The final USB renderer's prepared state was visually inspected.

Final USB evidence: `offgrid-responsiveness-uvPHCr` under Temp. The headless
browser supplies a minimal desktop marker to exercise the actual bundled
renderer's desktop preparation flow; it does not qualify native Electron chrome.
The service, inference/speech runtimes, UI and weights all came from the staged
USB kit. Fresh workspace/browser state remained on C:, separate from user data.

| Final USB workload | First visible text | Complete answer |
| --- | ---: | ---: |
| First greeting after startup preparation | 6.06 s | 7.09 s |
| Warm follow-up | 1.21 s | 1.99 s |
| Warm factual answer | 1.08 s | 1.64 s |
| Uploaded red square, correct answer | 1.92 s | 1.92 s |

Startup preparation took **53.55 s**, measured from opening the UI until the
model-prepared state. The service confirmed speculative startup prewarm was
disabled. The first real prompt still processed 602 tokens in **5.18 s**; loading
before the message does not eliminate that computation. No synthetic answer was
used to conceal it. Subsequent prompts reused the runtime's existing context.

First/repeated TTS took 4.15/2.94 s; first/repeated automatic recognition took
15.73/2.30 s. All four chat/image and four speech operations completed without
errors. These results do not meet the universal three-second target, and speech
startup remains an additional first-use cost. This is an improvement in startup
design and warm responsiveness, not completion of low-end hardware qualification.

## Kit 2 activation

Kit 2 was activated on 2026-11-26 as the unsigned `responsive-v3-local` build.
The final inventory contains **1,324 payload files / 8,924,512,715 bytes**.
Manifest SHA-256:
`3c87717c7b3cfab4bc372660319c0d727cfd2c60ce5c89e53834bb7c824fa33b`.

Full readback initially found two differing bundled Chromium files (`chrome.dll`
and `chrome.exe`). The mismatching copies were retained in local control evidence,
replaced from the verified master, and checked again. The complete USB inventory
then passed. Both replacement files also passed Windows unbuffered disk reads,
bypassing the OS file cache. The cause of the earlier mismatch was not established;
these checks do not certify the drive's unused capacity or long-term reliability.

The maintained workspace backup/restore succeeded. A second independent restore
matched all 20 resulting content files after SQLite WAL recovery; only the fresh
restore activation epoch intentionally differed. Original workspace fingerprints
and copied preferences were checked again immediately before activation. The
previous kit remains at `E:/OFFGRID-before-responsive-v3`, and the new active kit
is `E:/OFFGRID`. The clean master is retained separately without any workspace.
Activated path discovery, bundled service/UI identity and packaged desktop source
checks passed after the rename. The batch ledger now points kit 2 and future copies
at the new master; kit 1 and kits 3–10 were not updated by this operation.

Local control evidence is under `OffGrid-Kits/control/responsive-v3` in the user's
profile, including `drive-02-final-result.json`, the backup, full readback,
workspace comparison and unbuffered-read records. The bundled report is the
pre-activation measurement snapshot; this repository record includes the final
activation outcome. Section 9 of the OpenSpec change is complete for this local
follow-up; earlier clean-machine, language and release qualification tasks remain
open, as does the universal latency target described above.
