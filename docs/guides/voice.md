# Dictation and spoken responses

Use voice to draft a message or agent task, or listen to a Chat answer. These
controls are experimental and require a compatible speech runtime and model in
the connected OffGrid service. Typed Chat and Agents work without speech.

In Chat, the primary button offers **Talk** when the draft is empty and changes
to **Send** when you type or attach a file. While an answer runs, **Stop** remains
available. Talk has its own **Stop Talk** control throughout the spoken exchange.
The quieter microphone button dictates into the editor for review; it does not
send automatically. **Speak responses** and a link to Voice settings are in
the composer's Response settings. Model and voice selection live in
**Settings → Voice**. Changing settings does not start capture or playback.

In Talk, the orb responds to the microphone while you speak. The status below
it tells you when OffGrid is listening, transcribing, or speaking. With reduced
motion enabled, the orb stays still and the same status remains visible.
Cancel discards the recording or pending transcription and preserves typed text.

Automatic recognition uses Whisper's language detection when no language is
specified; it does not force English. Auto Talk stops with recoverable feedback
if audio frames cease or a short transcription exceeds its interactive deadline.
Stop Talk remains available. Qualified bundled runtimes can retain one small
Whisper worker and one Piper worker under verified package leases between turns.
Whisper keeps model weights but creates fresh recognition state per recording;
browser PCM recordings travel over private pipes without USB temporary files.
Piper uses its persistent JSON input protocol and removes temporary WAV output
from a private host temporary directory after each request. Chats and settings
still belong to the portable workspace. Workers release after 30 seconds idle,
on memory pressure, replacement, cancellation, or service shutdown. Whisper
weights larger than 512 MiB and older runtimes retain the existing one-shot CLI
path. Explicit model selections still select only the requested package.

CPU recognition and cold model loading can take longer than a short text reply.
See [starter responsiveness evidence](../quality/evidence/starter-responsiveness-2026-11-26.md)
for measured workloads and remaining limitations.

## Before you start

Three model roles are independent:

| Role | Used for | Where to select it |
| --- | --- | --- |
| Chat/language model | Producing answers and planning agent work | Model selector beside the Chat composer; agent model in its saved profile |
| Speech recognition (ASR) | Converting a recording into text | Voice settings → Recognition model |
| Speech generation (TTS) | Reading an answer aloud | Voice settings → Speech model |

Dictation needs ASR; playback needs TTS. A speech model does not replace the
language model and should not appear in its selector. You can use dictation
without playback, or playback without a microphone.

On Windows, a microphone permission error can come from the device-wide privacy
setting even when desktop-app access is enabled. In **Settings → Privacy &
security → Microphone**, check both **Microphone access** and **Let desktop apps
access your microphone**, then retry. OffGrid does not change these settings for
you. Downloading a different speech model cannot resolve an OS permission denial.

Check which service owns your workspace before installing anything. A model in
your Windows profile is not automatically installed in a Docker volume. See
[workspace selection](getting-started.md#check-which-workspace-you-opened).
The browser captures audio on your device; inference runs in the connected
service. If that service is on another computer, audio and synthesis text travel
to that computer. Do not describe that configuration as on-device inference.

## Download and select speech models

1. Open **Models** and choose **Speech recognition** in **Model category** for
   dictation, or **Speech generation** for playback.
2. Find a catalog entry or explicitly search Hugging Face by model/publisher.
3. Choose **Review download** on the result. Review size, required disk space,
   license and runtime availability there. Choose a variant only when the
   repository has multiple supported packages.
4. Choose **Download** in the same card. Wait for installation and verification;
   receiving 100% of the bytes is not the final step.
5. Open **Settings → Voice**, directly or through the composer's Response
   settings. Select recognition and speech models
   independently. If the chosen TTS profile offers voices, select a voice too.

There is no need to collect individual files for a supported online package.
Folder import is an advanced offline option. See [download recovery](model-discovery.md#speech-models-from-hugging-face)
for cancellation, resume, repair and removal.

**A model download does not install its executable runtime.** The native
desktop build packages Whisper on Windows, macOS and Linux. Windows and Linux
also package Piper. The macOS desktop and native CLI bundles omit Piper because
its pinned upstream archive lacks a required library. When the connected service
runs on a Mac with a local voice, select **macOS system voice** for playback.
Recognition and voice model weights remain separate downloads. Older installations and external services may
still lack those runtimes. Re-downloading weights will not fix a missing runtime:
update the matching desktop/service build. Qwen and other architectures have
different runtime requirements; a Hugging Face listing alone does not establish
support. Voice settings shows missing components and opens the matching model
category through **Set up recognition** or **Set up spoken responses**.

| Model or voice | Execution in this implementation |
| --- | --- |
| Whisper | Native desktop runtime packaged; requires compatible Whisper weights |
| Piper | Runtime packaged on Windows/Linux; unavailable in macOS bundles; requires ONNX voice weights and configuration |
| macOS system voice | Plays responses using a local system voice on the service Mac. Recognition still needs a compatible model. |
| Qwen3-ASR | Requires the reviewed local Qwen ASR runtime and complete package |
| Qwen3-TTS CustomVoice | Supported read-aloud adapter; requires its local runtime; real synthesis is not qualified by the recorded local checks |
| Qwen3-TTS Base / VoiceDesign | Not supported for response read-aloud; Base requires reference audio, and OffGrid does not introduce voice cloning |
| Kokoro | Supervised CPU read-aloud adapter; requires a separately prepared local Python runtime with `sherpa_onnx` and `soundfile`, plus the complete model package |
| Streaming Zipformer | Package acquisition is supported; its executable adapter is not implemented |

Search results and downloadable packages are not promises of execution support
or model quality. The [quality evidence](../quality/README.md)
owns measured qualification evidence.

Qwen CustomVoice uses automatic language handling instead of forcing English.
This does not add languages absent from the model. Kokoro's curated package
currently declares English voice `0`; the adapter does not infer additional
voices or languages from the Kokoro name. `OFFGRID_SPEECH_PYTHON` selects the
maintainer-prepared local speech interpreter. The desktop installer omits the
Kokoro Python runtime. Kokoro dependency installation, actual synthesis
quality and clean-machine latency require separate qualification.

Kokoro currently accepts the source-reviewed `sherpa-onnx` versions **1.12.20**
and **2.0.0**, with `soundfile`. Version 2.0.0 requires package lexicons;
espeak data alone is insufficient because that runtime ignores `data_dir`.
Other versions report unavailable until their API/frontend contract is reviewed.
Dependency readiness does not mean a real model has passed synthesis testing.
See the [upstream frontend change](https://github.com/k2-fsa/sherpa-onnx/pull/4055).

**Automatic** uses an available profile. An explicit selection that is removed
or becomes unavailable produces an error instead of silently changing models.
Selections are saved for the current account/workspace in this browser, not
synchronized across devices. Each recording or answer keeps its selected model
revision and voice until it finishes; preference changes affect the next one.

Click outside the settings panel or press **Escape** to close it without losing
selections. Escape restores keyboard focus to **Voice settings**.

## Dictate a chat or agent request

1. Open **Chat**. If you want an agent to handle the request, select its profile in the composer.
2. Choose **Use microphone**. OffGrid checks ASR availability before requesting
   microphone permission. Allow the browser/OS permission when prompted.
3. Speak a short message and pause. OffGrid ends capture after it detects speech
   followed by silence. Choose **Stop recording** if pause detection cannot
   distinguish speech from background noise. Capture also ends after two minutes.
4. Wait for transcription. The text is appended to your current draft, preserving
   typed edits made while recognition was running.
5. Review names, numbers and intent. Edit the draft and choose **Send**.

Dictation does **not** submit a task automatically, grant computer access, or
approve an action. Agent permissions and approvals still apply. Saying “yes”
into a recording is not an authorization mechanism.

While a recording or transcription is active, the microphone control can stop or
cancel that work. Before capture it distinguishes **Checking voice availability**
from **Waiting for microphone permission**, with **Cancel microphone setup**
available in both phases. After capture, **Transcribing** has a separate **Cancel
transcription** action; it is not labelled as recording. These setup/cancellation
labels use the shared interface translations. Linguistic review and speech-language
qualification are separate from interface language availability.
Changing composer context or leaving the page cancels pending
capture/transcription and releases microphone tracks, including late permission
results. This does not cancel an already-submitted agent task.

## Talk in Chat

Choose **Talk** in an ordinary Chat conversation with an empty draft. OffGrid
checks the selected local recognition and speech models, then starts listening.
When you finish speaking and pause, it transcribes and sends that utterance once.
The answer is shown in Chat and spoken after the turn commits. Supported browsers
keep one capture session open to detect the next utterance, including while an
answer is being prepared. During playback, automatic interruption requires the
device to report applied echo cancellation (`true` or `all`). OffGrid requests
all-output cancellation when the device advertises it; noise suppression is an
independent setting and is not required. If echo cancellation is unavailable,
Talk shows a hint to tap the microphone to interrupt playback. These settings do not
establish acoustic accuracy on every microphone or speaker.

Automatic Talk uses the responsive voice indicator and a single status instead
of an elapsed recording counter. Pause to send your utterance automatically;
the completion and discard buttons remain available while you speak. The exit
control stays in place as listening and transcription change.

Silence or an empty recognition result keeps Talk open and starts a fresh
listening cycle after a short delay. It does not send an empty message or replay
the recording. Ordinary dictation still reports when no speech was detected.

Tap the microphone (**Talk now**) to interrupt playback and return to listening. The chat bubble opens the transcript.
**Stop Talk** ends the voice session; if a Chat turn is in progress, it also
requests cancellation. Typing in the composer or switching the Chat model ends
Talk without discarding your draft. A failed or uncertain turn pauses the loop
for review and is never sent again automatically. Talk is session-only and does
not grant agent, computer or network authority.

Noise, microphone gain and browser audio restrictions can prevent pause detection
or playback. Manual Stop and ordinary text Chat remain available. Isolated
browser checks do not qualify every physical microphone, speaker or language.

Short manually completed recordings receive silent tail padding because the
bundled Whisper engine otherwise returns no transcript below one second. Stop
remains immediate. Browser-encoded dictation is converted to mono PCM16 at
16 kHz before recognition. If recognition returns no text, your draft remains
editable and unchanged. After microphone permission has been granted, recovery
offers an input-device selector; the choice lasts only for the open app session
and also applies to the next Talk session. Disconnected devices cancel partial
recordings instead of submitting them. The level meter shows incoming energy,
not proof that the recognition model understood words.

## Listen to Chat answers

For an existing answer, choose its **Read aloud** control. It shows preparation
while the runtime loads/generates audio; use **Stop reading** to cancel.

For new answers, enable **Speak responses** in the composer before sending.
This checks TTS readiness and speaks bounded chunks as answer text arrives. The
setting lasts only for the open Chat page; it does not replay history or remain
enabled after leaving and returning.

Complete sentences can play before the answer is saved, so that speech is
provisional. The final incomplete fragment waits for committed completion.
Text and citations remain authoritative. Playback uses cleaned visible prose,
not raw Markdown or executable code.

| Control | Effect |
| --- | --- |
| Stop recording / cancel transcription | Ends microphone work; does not stop an accepted task |
| Stop reading / stop speaking | Stops playback and pending synthesis; does not undo a tool action |
| Chat Stop | Stops audio and requests cancellation of text generation |
| Leave Chat | Stops playback and pending capture; does not silently cancel accepted background tasks |
| Agent task controls | Pause, resume or stop the actual durable task according to its current state |

This is chunked speech during text streaming, not native audio-token streaming.
At most one speech chunk is prefetched. If playback falls too far behind, audio
stops with an explanation while text generation continues. Cold model loading
and CPU synthesis can still be slow; interactive latency is not guaranteed.

## Troubleshoot without deleting your models

| Symptom | Next step |
| --- | --- |
| Installed model is unavailable in Voice settings | Inspect its runtime/profile issue; installed bytes and runnable inference are different states |
| Base model cannot read answers | Select a compatible direct-speech model, not Qwen Base or VoiceDesign |
| No microphone permission prompt | Check ASR readiness first; then browser/OS microphone permission and whether capture is available in this context |
| Microphone works on localhost but not a remote HTTP page | Use a correctly secured deployment; do not disable browser security to enable capture |
| Transcription works but no answer appears | Select a working chat model, inspect the generation error, and use request-status recovery before resending |
| Text arrives but there is no sound | Enable Speak responses before sending, or use Read aloud; check TTS availability, playback errors, output device and system volume |
| Model selection disappeared | Confirm the service/workspace and browser account, then explicitly reselect an available model |
| Speech preparation is slow | Try a short answer; check memory contention and CPU runtime suitability, not only download size |
| Model removal says it is in use | Stop playback/transcription and wait for the runtime lease to release; do not manually delete managed files |
| Qwen rejects an explicit recognition language | Supported codes such as `en`, `fr`, `ar` and `pt` are normalized to Qwen language names. Unsupported languages fail explicitly; omitting the field or using `auto` requests detection |

For a read-only service diagnosis, inspect **GET `/v1/audio/status`** using your
usual authenticated client. `profiles[].available` describes runtime availability;
`smoke_tested` records a successful request in the current service lifetime, not
accuracy or hardware qualification. See the [speech API contract](../reference/api.md#experimental-speech-compatibility-endpoints).

Keep credentials, private audio and transcripts out of support reports. Include
the OffGrid version, client/OS, service location, selected package revision,
runtime and exact safe error text instead.

## Current boundaries

In the desktop quick window, start **Talk**. Leave the window visible while your editor or browser has focus. Say “stop speaking” to interrupt playback, “stop the task” to cancel the active work, or “stop listening” to close voice capture. These standalone commands currently use English. Dismissing the window ends capture.

On a matching desktop and service, the shield beside the Talk input shows the current access policy or status. It opens the same choices as the text composer. Choose the approval policy there and use **Settings** to select a folder on the Windows x64 desktop. If work needs a new site, folder or permission, review it in Talk and confirm the device prompt when required. An approved scope carries through covered follow-ups. Older services can open the waiting request in Chat.

For the spoken editing and browser rehearsal, the [hands-free demo runbook](hands-free-device-demo.md#what-can-i-demonstrate-today) records which steps used synthetic audio, a live provider or an actual editor, and which still require a physical run.

This preview does not provide always-on listening, wake words, acoustically qualified full-duplex Talk,
voice-only consequential approvals, agent progress narration, or the planned
recording-review-to-Knowledge workflow. File transcription APIs do not establish
that those UI workflows exist. Voice preferences, capture and playback feedback
use the shared interface translations; technical model identities and service-provided
diagnostics retain their original text. Interface locale alone does not establish
recognition-language support or native-speaker translation review.

Speech inference does not silently fall back to a hosted provider or download
code/models during inference. Model acquisition can use the network explicitly.
The preview's short-lived microphone processing is not an archival recording
feature; the resulting draft and any submitted text follow normal conversation
and task persistence. Keep sensitive speech out of a workspace you do not trust.
