import { defineMessages } from './catalog';
import type { LocaleCode } from './index';

type TalkCopy = { start: string; stop: string; checking: string; listening: string; transcribing: string; thinking: string; speaking: string; talkNow: string; attention: string; draft: string };

const copy = defineMessages<TalkCopy>("i18n/talk:copy", {
  en: { start: 'Talk', stop: 'Stop Talk', checking: 'Checking voice', listening: 'Listening', transcribing: 'Transcribing', thinking: 'Working on your reply', speaking: 'Speaking', talkNow: 'Talk now', attention: 'Talk paused. Review your draft and the latest turn.', draft: 'Send or clear your current draft before starting Talk.' },
  fr: { start: 'Parler', stop: 'Arrêter', checking: 'Vérification de la voix', listening: 'Écoute', transcribing: 'Transcription', thinking: 'Préparation de la réponse', speaking: 'Lecture', talkNow: 'Parler maintenant', attention: 'Conversation en pause. Vérifiez le brouillon et le dernier échange.', draft: 'Envoyez ou effacez le brouillon avant de commencer.' },
  es: { start: 'Hablar', stop: 'Detener', checking: 'Comprobando voz', listening: 'Escuchando', transcribing: 'Transcribiendo', thinking: 'Preparando respuesta', speaking: 'Hablando', talkNow: 'Hablar ahora', attention: 'Conversación pausada. Revisa el borrador y el último turno.', draft: 'Envía o borra el borrador antes de empezar.' },
  de: { start: 'Sprechen', stop: 'Beenden', checking: 'Sprache prüfen', listening: 'Hört zu', transcribing: 'Transkribieren', thinking: 'Antwort wird vorbereitet', speaking: 'Spricht', talkNow: 'Jetzt sprechen', attention: 'Gespräch pausiert. Entwurf und letzten Austausch prüfen.', draft: 'Entwurf vor dem Start senden oder löschen.' },
  ar: { start: 'تحدث', stop: 'إيقاف الحديث', checking: 'فحص الصوت', listening: 'استماع', transcribing: 'نسخ الكلام', thinking: 'إعداد الرد', speaking: 'تحدث', talkNow: 'تحدث الآن', attention: 'توقف الحديث. راجع المسودة وآخر رد.', draft: 'أرسل المسودة أو امسحها قبل البدء.' },
  sw: { start: 'Zungumza', stop: 'Simamisha', checking: 'Kukagua sauti', listening: 'Kusikiliza', transcribing: 'Kunakili', thinking: 'Kuandaa jibu', speaking: 'Kuzungumza', talkNow: 'Zungumza sasa', attention: 'Mazungumzo yamesimama. Kagua rasimu na jibu la mwisho.', draft: 'Tuma au futa rasimu kabla ya kuanza.' },
  sn: { start: 'Taura', stop: 'Misa kutaura', checking: 'Kuongorora izwi', listening: 'Kuteerera', transcribing: 'Kunyora izwi', thinking: 'Kugadzira mhinduro', speaking: 'Kutaura', talkNow: 'Taura izvozvi', attention: 'Hurukuro yamira. Tarisa gwaro nemhinduro yekupedzisira.', draft: 'Tumira kana bvisa gwaro usati watanga.' },
  nd: { start: 'Khuluma', stop: 'Misa ukukhuluma', checking: 'Ukuhlola ilizwi', listening: 'Ukulalela', transcribing: 'Ukubhala ilizwi', thinking: 'Ukulungisa impendulo', speaking: 'Ukukhuluma', talkNow: 'Khuluma khathesi', attention: 'Ingxoxo imisiwe. Hlola umbhalo lempendulo yokucina.', draft: 'Thumela kumbe sula umbhalo ungaqalisi.' },
  zu: { start: 'Khuluma', stop: 'Misa ukukhuluma', checking: 'Ukuhlola izwi', listening: 'Ukulalela', transcribing: 'Ukubhala izwi', thinking: 'Ukulungisa impendulo', speaking: 'Ukukhuluma', talkNow: 'Khuluma manje', attention: 'Ingxoxo imisiwe. Hlola okusalungiswa nempendulo yakamuva.', draft: 'Thumela noma sula okusalungiswa ngaphambi kokuqala.' },
});
export const talkText = (locale: LocaleCode) => copy[locale];

const interruption = defineMessages<string>('i18n/talk:interruption', {
  en: 'Tap the microphone to interrupt playback.',
  fr: 'Touchez le micro pour interrompre la lecture.',
  es: 'Toca el micrófono para interrumpir la reproducción.',
  de: 'Tippen Sie auf das Mikrofon, um die Wiedergabe zu unterbrechen.',
  ar: 'اضغط على الميكروفون لمقاطعة التشغيل.',
  sw: 'Gusa maikrofoni ili kukatiza uchezaji.',
  sn: 'Bata maikorofoni kuti umise kuridzwa kwezwi.',
  nd: 'Thinta umbhobho ukuze umise ukudlala kwelizwi.',
  zu: 'Thepha imakrofoni ukuze umise ukudlala kwezwi.',
});
export const talkInterruptionText = (locale: LocaleCode) => interruption[locale];

export const voicePhaseLabels = defineMessages('i18n/talk:phaseLabels',{
 en:{reply:'Thinking',audio:'Preparing audio'}, fr:{reply:'Réflexion',audio:'Préparation audio'},
 de:{reply:'Denkt nach',audio:'Audio wird vorbereitet'}, es:{reply:'Pensando',audio:'Preparando audio'},
 ar:{reply:'جارٍ التفكير',audio:'جارٍ إعداد الصوت'}, sw:{reply:'Inafikiri',audio:'Inaandaa sauti'},
 sn:{reply:'Kufunga',audio:'Kugadzirira ruzha'}, nd:{reply:'Iyacabangisisa',audio:'Ilungisa umsindo'},
 zu:{reply:'Iyacabangisisa',audio:'Ilungiselela umsindo'}
});
