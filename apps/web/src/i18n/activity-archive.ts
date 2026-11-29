import { defineMessages } from './catalog';
import type { LocaleCode } from './index';
const labels = defineMessages<readonly [string,string,string,string]>("i18n/activity-archive:labels", {
  en: ['Archived', 'Archive from Activity', 'Restore to Activity', 'This moves the record out of everyday Activity. Its outcome stays unchanged and recovery evidence is retained. It does not stop processes, undo actions or rerun work.'],
  fr: ['Archivés', 'Archiver l’activité', 'Restaurer l’activité', 'Le dossier quitte l’activité courante. Son résultat et ses preuves sont conservés. Aucun processus n’est arrêté, aucune action annulée ou relancée.'],
  de: ['Archiviert', 'Aktivität archivieren', 'Aktivität wiederherstellen', 'Der Eintrag wird aus der täglichen Aktivität entfernt. Ergebnis und Wiederherstellungsnachweise bleiben erhalten. Prozesse werden nicht beendet und Aktionen weder rückgängig gemacht noch wiederholt.'],
  es: ['Archivados', 'Archivar actividad', 'Restaurar actividad', 'El registro sale de la actividad diaria. Se conservan su resultado y las pruebas de recuperación. No detiene procesos, deshace acciones ni repite el trabajo.'],
  ar: ['المؤرشفة', 'أرشفة النشاط', 'استعادة النشاط', 'يُنقل السجل من النشاط اليومي مع الاحتفاظ بالنتيجة وأدلة الاستعادة. لا تُوقف العمليات ولا تُلغى الإجراءات ولا يُعاد تنفيذ العمل.'],
  sw: ['Zilizohifadhiwa', 'Hifadhi shughuli', 'Rudisha kwenye shughuli', 'Rekodi inaondolewa kwenye shughuli za kila siku. Matokeo na ushahidi wa urejeshaji vinabaki. Haisimamishi michakato, kutengua hatua wala kurudia kazi.'],
  sn: ['Zvakachengetwa', 'Chengeta chiitiko', 'Dzosa chiitiko', 'Rekodhi inobviswa pazviitiko zvezuva nezuva. Mhedzisiro nehumbowo zvinoramba zvakachengetwa. Hazvimisi mapurogiramu, kudzosa zviito kana kudzokorora basa.'],
  nd: ['Okugciniweyo', 'Gcina umsebenzi', 'Buyisela umsebenzi', 'Irekhodi iyasuswa emisebenzini yansuku zonke. Imiphumela lobufakazi kuyagcinwa. Lokhu akumisi izinhlelo, akuguquli izenzo kumbe kuphinde umsebenzi.'],
  zu: ['Okugciniwe', 'Gcina umsebenzi', 'Buyisela umsebenzi', 'Irekhodi lisuswa emisebenzini yansuku zonke. Imiphumela nobufakazi kuyagcinwa. Lokhu akumisi izinhlelo, akuhlehlisi izenzo noma kuphinde umsebenzi.'],
});
const cleanup = defineMessages<readonly [string,string,string,string]>('i18n/activity-archive:cleanup', {
  en: ["Archive finished work","Move {count} finished entries to Archived? You can restore them there. Your conversations stay available in Chat.","{count} entries could not be archived. Review them and try again.","This entry belongs to a conversation. Its history is kept with the chat."],
  fr: ["Archiver le travail terminé","Déplacer {count} entrées terminées vers les archives ? Vous pourrez les restaurer. Vos conversations restent dans le chat.","Échec de l’archivage pour {count} entrées. Vérifiez-les puis réessayez.","Cette entrée appartient à une conversation. Son historique est conservé avec elle."],
  de: ["Abgeschlossene Arbeit archivieren","{count} abgeschlossene Einträge ins Archiv verschieben? Dort lassen sie sich wiederherstellen. Deine Chats bleiben verfügbar.","{count} Einträge konnten nicht archiviert werden. Prüfe sie und versuche es erneut.","Dieser Eintrag gehört zu einem Chat und bleibt in dessen Verlauf erhalten."],
  es: ["Archivar trabajo terminado","¿Mover {count} entradas terminadas al archivo? Podrás restaurarlas allí. Tus conversaciones seguirán en el chat.","No se pudieron archivar {count} entradas. Revísalas y vuelve a intentarlo.","Esta entrada pertenece a una conversación y se conserva con su historial."],
  ar: ["أرشفة الأعمال المنتهية","هل تريد نقل {count} من السجلات المكتملة إلى الأرشيف؟ يمكنك استعادتها منه. تبقى المحادثات متاحة في الدردشة.","تعذرت أرشفة {count} من السجلات. راجعها وحاول مجددًا.","ينتمي هذا السجل إلى محادثة ويُحفظ في سجلها."],
  sw: ["Hifadhi kazi zilizokamilika","Hamisha maingizo {count} yaliyokamilika hadi kwenye kumbukumbu? Unaweza kuyarejesha. Mazungumzo yako yatabaki kwenye gumzo.","Maingizo {count} hayakuhifadhiwa. Yakague kisha ujaribu tena.","Ingizo hili ni sehemu ya mazungumzo na huhifadhiwa pamoja na gumzo."],
  sn: ["Chengeta mabasa apera","Endesa zvinyorwa {count} zvakapera kudura? Unogona kuzvidzosa ikoko. Hurukuro dzako dzinoramba dziripo.","Zvinyorwa {count} hazvina kuendeswa kudura. Zviongorore woedzazve.","Chinyorwa ichi ndechehurukuro uye chinochengetwa pamwe nayo."],
  nd: ["Gcina imisebenzi ephelileyo","Hambisa amarekhodi {count} aqediweyo endaweni yokugcina? Ungawabuyisela. Izingxoxo zakho ziyahlala zikhona.","Amarekhodi {count} awagcinwanga. Wawahlolisise uzame futhi.","Leli rekhodi lingelengxoxo futhi ligcinwa layo."],
  zu: ["Gcina imisebenzi eqediwe","Hambisa amarekhodi {count} aqediwe kungobo yomlando? Ungawabuyisela lapho. Izingxoxo zakho zihlala zikhona.","Amarekhodi {count} awakwazanga ukugcinwa. Wahlole bese uzama futhi.","Leli rekhodi liyingxenye yengxoxo futhi ligcinwa kanye nayo."],
});
export function activityArchive(locale:LocaleCode) {
  const [archived,archive,restore,body]=labels[locale];
  const [bulk,review,failed,conversation]=cleanup[locale];
  return {archived,archive,restore,body,bulk,review,failed,conversation};
}
