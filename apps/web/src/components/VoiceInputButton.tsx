import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { api } from '../api/client';
import { Icon } from './Icon';
import { useI18n } from '../i18n';
import { voiceText } from '../i18n/voice';
import { operationFeedback } from '../i18n/operation-feedback';
import { spokenProse, stopSpeechEvent } from '../lib/response-speech';
import { selectSpeech, SpeechSetupRequired, useVoicePreferences } from '../lib/voice-preferences';
import { UtilityPopover } from './UtilityPopover';
import { voiceSettingsText } from '../i18n/voice-settings';
import { observeSpeechPause } from '../lib/speech-pause';
import {ContinuousVoiceInput} from './ContinuousVoiceInput';
import type {ContinuousVoiceConfig} from '../lib/voice-capture';
import {recordingWav} from '../lib/recording-wav';
import {microphoneChoices, microphoneConstraints, selectedMicrophone, selectMicrophone} from '../lib/microphone';
import {microphoneText} from '../i18n/microphone';

type RecordingWork = { controller: AbortController; stream?: MediaStream; recorder?: MediaRecorder; timer?: number; stopPause?: () => void; stopDevice?: () => void };
type CapturePhase = 'idle' | 'checking' | 'permission' | 'recording' | 'transcribing' | 'monitoring';

export type VoiceInputProps = {speechStatus?: import('../api/client').AudioStatus; onTranscript: (text: string) => void; onFailure?: (message: string) => void; onSilence?: () => void; onPhaseChange?: (phase: CapturePhase) => void; onLevel?: (level: number) => void; autoStart?: boolean; contextKey: string; disabled?: boolean; compact?: boolean; continuous?: ContinuousVoiceConfig; onCaptureStart?: () => boolean};

export function VoiceInputButton(props: VoiceInputProps) {
  return props.continuous ? <ContinuousVoiceInput {...props} continuous={props.continuous} fallback={ManualVoiceInputButton}/> : <ManualVoiceInputButton {...props}/>;
}

function ManualVoiceInputButton({ onTranscript, onFailure, onSilence, onPhaseChange, onLevel, autoStart = false, contextKey, disabled = false, compact = false, onCaptureStart, speechStatus }: VoiceInputProps) {
  const { preferences } = useVoicePreferences();
  const { locale, messages } = useI18n();
  const copy = voiceText(locale);
  const feedback = operationFeedback(locale);
  const micCopy = microphoneText[locale];
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [device, setDevice] = useState(selectedMicrophone);
  const [phase, setPhase] = useState<CapturePhase>('idle');
  const [levels, setLevels] = useState<number[]>(Array(12).fill(0));
  useEffect(()=>onLevel?.(phase==='recording'?(levels.at(-1)??0):0),[levels,phase,onLevel]);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (phase !== 'recording') return;
    const started = performance.now();
    setSeconds(0);
    const timer = window.setInterval(() => setSeconds(Math.floor((performance.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [phase]);
  useEffect(() => onPhaseChange?.(phase), [phase, onPhaseChange]);
  const [failure, setFailure] = useState<{ key?: 'failed' | 'permission' | 'unsupported'; message?: string } | null>(null);
  const error = failure?.key ? copy[failure.key] : failure?.message ?? '';
  const currentCopy = useRef(copy); currentCopy.current = copy;
  const [setupRequired, setSetupRequired] = useState(false);
  const current = useRef<RecordingWork | null>(null);
  // Use the current draft callback, but never deliver a result to another composer.
  const target = useRef({ contextKey, onTranscript, onFailure, onSilence });
  target.current = { contextKey, onTranscript, onFailure, onSilence };
  const fail = (message: string) => { setFailure({ message }); target.current.onFailure?.(message); };
  const failKnown = (key: 'failed' | 'permission' | 'unsupported') => { setFailure({ key }); target.current.onFailure?.(currentCopy.current[key]); };
  const cancel = () => {
    const work = current.current;
    current.current = null;
    if (!work) return;
    work.controller.abort();
    clearTimeout(work.timer);
    work.stopPause?.();
    work.stopDevice?.();
    if (work.recorder?.state === 'recording') work.recorder.stop();
    work.stream?.getTracks().forEach(track => track.stop());
  };
  useEffect(() => {
    setPhase('idle'); setFailure(null); setSetupRequired(false);
    return cancel;
  }, [contextKey]);
  useEffect(() => {
    const dismiss = () => { cancel(); setPhase('idle'); };
    const visibility = () => { if (document.hidden) dismiss(); };
    window.addEventListener('offgrid-desktop-dismiss', dismiss);
    document.addEventListener('visibilitychange', visibility);
    return () => { window.removeEventListener('offgrid-desktop-dismiss', dismiss); document.removeEventListener('visibilitychange', visibility); };
  }, []);
  const stop = () => {
    const work = current.current;
    if (work?.recorder?.state === 'recording') {
      clearTimeout(work.timer);
      work.stopPause?.();
      work.stopDevice?.();
      setPhase('transcribing');
      work.recorder.stop();
      work.stream?.getTracks().forEach(track => track.stop());
    } else { cancel(); setPhase('idle'); }
  };

  const start = async () => {
    if (current.current || disabled) return;
    setFailure(null);
    setSetupRequired(false);
    setLevels(Array(12).fill(0));
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      failKnown('unsupported');
      return;
    }
    const work: RecordingWork = { controller: new AbortController() };
    current.current = work;
    setPhase('checking');
    const active = () => current.current === work && !work.controller.signal.aborted && target.current.contextKey === contextKey;
    try {
      // Check the service before requesting a device permission. This prevents
      // a confusing microphone prompt when no local ASR runtime is installed.
      const status = speechStatus ?? await api.audioStatus(work.controller.signal);
      if (!active()) return;
      const selection = selectSpeech(status, preferences, 'asr', locale);
      setPhase('permission');
      const input = await navigator.mediaDevices.getUserMedia(microphoneConstraints());
      if (!active()) { input.getTracks().forEach(track => track.stop()); return; }
      work.stream = input;
      const tracks = input.getAudioTracks?.() ?? input.getTracks();
      if (!tracks.length || tracks.some(track => track.readyState === 'ended')) throw new Error(micCopy.lost);
      const disconnected = () => { if (active()) { cancel(); setPhase('idle'); fail(micCopy.lost); } };
      tracks.forEach(track => track.addEventListener?.('ended', disconnected));
      work.stopDevice = () => tracks.forEach(track => track.removeEventListener?.('ended', disconnected));
      void microphoneChoices().then(choices => {if (active()) setDevices(choices);}).catch(() => {});
      window.dispatchEvent(new Event(stopSpeechEvent));
      if (onCaptureStart && !onCaptureStart()) { cancel(); setPhase('idle'); failKnown('failed'); return; }
      const chunks: Blob[] = [];
      let bytes = 0;
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'].find(value => MediaRecorder.isTypeSupported(value));
      const next = new MediaRecorder(input, mime ? { mimeType: mime } : undefined);
      work.recorder = next;
      next.ondataavailable = event => {
        if (!active() || !event.data.size) return;
        bytes += event.data.size;
        if (bytes > 12 * 1024 * 1024) { cancel(); setPhase('idle'); failKnown('failed'); return; }
        chunks.push(event.data);
      };
      next.onerror = () => { if (active()) { cancel(); failKnown('failed'); setPhase('idle'); } };
      next.onstop = async () => {
        clearTimeout(work.timer);
        work.stopPause?.();
        work.stopDevice?.();
        work.stream?.getTracks().forEach(track => track.stop());
        if (!active()) return;
        setPhase('transcribing');
        try {
          const blob = new Blob(chunks, { type: next.mimeType || 'audio/webm' });
          const wav = await recordingWav(blob);
          if (!active()) return;
          if (!wav) { target.current.onSilence?.(); return; }
          const result = await api.transcribeAudio(wav, 'offgrid-recording.wav', work.controller.signal, selection);
          if (active() && result.text.trim()) target.current.onTranscript(result.text.trim());
          else if (active()) target.current.onSilence?.();
        } catch (reason) {
          if (active()) {
            if (reason instanceof RangeError && reason.message === 'audio_capture_limit') failKnown('failed');
            else fail(reason instanceof Error ? reason.message : currentCopy.current.failed);
          }
        } finally { if (active()) { current.current = null; setPhase('idle'); } }
      };
      next.start(1000);
      work.stopPause = observeSpeechPause(input, () => { if (active()) stop(); }, level => {
        if (active()) setLevels(previous => [...previous.slice(1), Math.min(1, Math.sqrt(Math.max(0, level)) * 2.5)]);
      });
      work.timer = window.setTimeout(() => { if (active()) stop(); }, 120_000);
      setPhase('recording');
    } catch (reason) {
      if (!active()) return;
      cancel(); setPhase('idle');
      setSetupRequired(reason instanceof SpeechSetupRequired);
      if ((reason as DOMException)?.name === 'NotAllowedError') failKnown('permission');
      else fail(reason instanceof Error ? reason.message : currentCopy.current.failed);
    }
  };
  useEffect(() => {
    // Request a device only for the committed capture. React may dispose and
    // remount an effect synchronously even when the cached ASR status is ready.
    let live = true;
    if (autoStart) queueMicrotask(() => { if (live) void start(); });
    return () => { live = false; };
  }, [autoStart, contextKey]);

  const label = phase === 'recording' ? copy.stop : phase === 'transcribing' ? feedback.cancelTranscription : phase === 'idle' ? copy.record : feedback.cancelVoice;
  const status = phase === 'checking' ? feedback.checkingVoice : phase === 'permission' ? feedback.permissionPending : phase === 'transcribing' ? copy.transcribing : '';
  if (compact && error) return <span className="voice-input-control voice-input-compact" data-capture-phase={phase}>
    <UtilityPopover floatInCommandWindow defaultOpen label={voiceSettingsText(locale).title} trigger={<Icon name="mic" size={18} />} triggerClassName="icon-button voice-needs-setup" className="composer-voice-recovery" align="end">
      <p className="voice-error" role="status">{error}</p>
      {(devices.length > 0 || device) && <label className="field">{micCopy.device}<select aria-label={micCopy.device} value={device} onChange={event => {setDevice(event.target.value); selectMicrophone(event.target.value);}}>
        <option value="">{micCopy.system}</option>{device && !devices.some(input => input.deviceId === device) && <option value={device} disabled>{micCopy.device} · {messages.settings.unavailable}</option>}{devices.map((input, index) => <option key={input.deviceId} value={input.deviceId}>{input.label || `${micCopy.device} ${index + 1}`}</option>)}
      </select></label>}
      {setupRequired && <a className="composer-settings-link" href="#/settings/voice">{voiceSettingsText(locale).title}</a>}
      <button type="button" className="secondary-button" disabled={disabled} onClick={() => void start()}>{copy.record}</button>
    </UtilityPopover>
  </span>;
  return <span className={`voice-input-control${compact ? ' voice-input-compact' : ''}`} data-capture-phase={phase}>
    {compact && phase !== 'idle' && <span className="voice-capture-feedback">
      <span className="speech-orb" data-phase={phase} aria-hidden="true" style={{ '--speech-scale': 1 + (levels.at(-1) ?? 0) * .4 } as CSSProperties}>{phase !== 'recording' && <span className="voice-progress" />}</span>
      {phase === 'recording' && <span className="voice-wave" aria-hidden="true">{levels.map((level, index) => <i key={index} style={{ height: `${3 + level * 21}px` }} />)}</span>}
      <span role="status">{phase === 'recording' ? copy.recording : status}</span>
      {phase === 'recording' && <span className="voice-duration" aria-hidden="true">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>}
    </span>}
    {compact && phase === 'recording' && <button type="button" className="voice-discard" aria-label={messages.models.cancel} title={messages.models.cancel} onClick={() => { cancel(); setPhase('idle'); }}><Icon name="close" size={17} /></button>}
    <button type="button" className={phase === 'recording' ? 'voice-button recording' : 'voice-button'} disabled={disabled && !current.current} onClick={current.current ? stop : () => void start()} aria-label={label} aria-pressed={phase === 'recording'} aria-busy={phase === 'checking' || phase === 'permission' || phase === 'transcribing'} title={label}>
      <Icon name={phase === 'recording' ? autoStart ? 'mic' : 'check' : phase !== 'idle' ? 'close' : 'mic'} size={18} />
      <span className={compact ? 'sr-only' : undefined}>{phase === 'recording' ? copy.recording : label}</span>
    </button>
    {status && !compact && <small role="status">{status}</small>}
    {error && <small className="voice-error" role="status">{error}</small>}
    {setupRequired && <a className="composer-settings-link" href="#/settings/voice">{voiceSettingsText(locale).title}</a>}
  </span>;
}

// Deterministic cleanup speaks visible prose, not code, raw Markdown or URLs.
// Small bounded chunks reduce time to first playback without simultaneous jobs.
export function speechChunks(text: string): string[] {
  const plain = spokenProse(text);
  const chunks: string[] = [];
  let rest = plain;
  while (rest.length) {
    const limit = chunks.length ? 280 : 160;
    if (rest.length <= limit) { chunks.push(rest); break; }
    const head = rest.slice(0, limit);
    const sentence = [...head.matchAll(/[.!?。！？](?:\s|$)/g)].pop();
    const end = sentence && sentence.index! > 35 ? sentence.index! + sentence[0].length : head.lastIndexOf(' ');
    const cut = end > 0 ? end : limit;
    chunks.push(rest.slice(0, cut).trim()); rest = rest.slice(cut).trim();
  }
  return chunks;
}

const playbackEvent = stopSpeechEvent;

export function ReadAloudButton({ text }: { text: string }) {
  const { preferences } = useVoicePreferences();
  const { locale } = useI18n();
  const copy = voiceText(locale);
  const [state, setState] = useState<'idle' | 'preparing' | 'playing'>('idle');
  const [error, setError] = useState('');
  const current = useRef<{ controller: AbortController; player: HTMLAudioElement; url?: string } | null>(null);

  const dispose = () => {
    const work = current.current;
    current.current = null;
    if (!work) return;
    work.controller.abort();
    work.player.pause();
    work.player.removeAttribute('src');
    work.player.load();
    if (work.url) URL.revokeObjectURL(work.url);
  };
  const stop = () => { dispose(); setState('idle'); };
  useEffect(() => {
    const visibility = () => { if (document.hidden) stop(); };
    window.addEventListener(playbackEvent, stop);
    window.addEventListener('offgrid-desktop-dismiss', stop);
    document.addEventListener('visibilitychange', visibility);
    return () => { window.removeEventListener(playbackEvent, stop); window.removeEventListener('offgrid-desktop-dismiss', stop); document.removeEventListener('visibilitychange', visibility); dispose(); };
  }, []);
  useEffect(() => { stop(); setError(''); }, [text]);

  const speak = async () => {
    if (current.current) { stop(); return; }
    window.dispatchEvent(new Event(playbackEvent));
    setError('');
    setState('preparing');
    const work = { controller: new AbortController(), player: new Audio(), url: undefined as string | undefined };
    current.current = work;
    const timer = window.setTimeout(() => {
      if (current.current === work) { stop(); setError(copy.speechTimeout); }
    }, 300_000);
    try {
      const status = await api.audioStatus(work.controller.signal);
      if (current.current !== work) return;
      const selection = selectSpeech(status, preferences, 'tts', locale);
      const chunks = speechChunks(text);
      if (!chunks.length) throw new Error(copy.noSpeech);
      // At most one look-ahead request; errors are settled immediately so a
      // cancelled prefetch cannot produce an unhandled rejection or stale audio.
      const prepare = (chunk: string) => api.synthesizeSpeech(chunk, work.controller.signal, selection)
        .then(blob => ({ blob, error: null as unknown }), error => ({ blob: null, error }));
      let pending = prepare(chunks[0]);
      for (let index = 0; index < chunks.length; index++) {
        if (work.controller.signal.aborted) break;
        setState('preparing');
        const result = await pending;
        if (result.error) throw result.error;
        if (current.current !== work) break;
        if (!result.blob) throw new Error(copy.speechFailed);
        work.url = URL.createObjectURL(result.blob);
        work.player.src = work.url;
        if (index + 1 < chunks.length) pending = prepare(chunks[index + 1]);
        await new Promise<void>((resolve, reject) => {
          const cleanup = () => { work.player.onended = null; work.player.onerror = null; work.controller.signal.removeEventListener('abort', aborted); };
          const ended = () => { cleanup(); resolve(); };
          const aborted = () => { cleanup(); reject(new DOMException('Playback stopped', 'AbortError')); };
          work.player.onended = ended;
          work.player.onerror = () => { cleanup(); reject(new Error(copy.speechFailed)); };
          work.controller.signal.addEventListener('abort', aborted, { once: true });
          void work.player.play().then(() => { if (current.current === work) setState('playing'); }).catch(reason => { cleanup(); reject(reason); });
        });
        if (work.url) { URL.revokeObjectURL(work.url); work.url = undefined; }
      }
    } catch (reason) {
      if (current.current === work && !work.controller.signal.aborted) setError(reason instanceof Error ? reason.message : copy.speechFailed);
    } finally {
      window.clearTimeout(timer);
      if (current.current === work) stop();
    }
  };
  return <span className="voice-input-control message-speech" data-state={state}>
    <button type="button" className="message-copy voice-speak-button" onClick={() => void speak()} aria-label={state === 'idle' ? copy.speak : copy.stopSpeaking} aria-pressed={state !== 'idle'} title={state === 'preparing' ? copy.preparingHint : state === 'idle' ? copy.speak : copy.stopSpeaking}>
      {state === 'preparing' ? <span className="speech-preparing-indicator" aria-hidden="true" /> : <Icon name={state === 'playing' ? 'stop' : 'speaker'} size={14} />}
      {state !== 'idle' && copy.stopSpeaking}
    </button>
    {state === 'preparing' && <small className="sr-only" role="status">{copy.preparingHint}</small>}
    {error && <small className="voice-error" role="alert">{error}</small>}
  </span>;
}
