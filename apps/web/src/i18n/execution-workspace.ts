import { defineMessages } from './catalog';
import type { LocaleCode } from './index';

export const removeChatFolder = defineMessages<string>('i18n/execution-workspace:removeChatFolder', {
  en:'Remove folder from chat', fr:'Retirer le dossier du chat', de:'Ordner aus dem Chat entfernen',
  es:'Quitar carpeta del chat', ar:'إزالة المجلد من الدردشة', sw:'Ondoa folda kwenye gumzo',
  sn:'Bvisa folda muhurukuro', nd:'Susa ifolda engxoxweni', zu:'Susa ifolda engxoxweni',
});

const en = {
  label: 'Workspace', none: 'No host folder', help: 'Select a connected, locally approved host. This does not create permissions or use the service folder.',
  empty: 'No approved hosts connected. Start one with offgrid agent workspace start FOLDER, then refresh.',
  unavailable: 'Selected host is unavailable. Reconnect it or explicitly choose another workspace before sending.',
  unsupported: 'Native execution is unavailable on this service. Nothing was granted.',
  refresh: 'Refresh hosts', read: 'Read files', edit: 'Edit files', commands: 'Project commands', local: 'Local host · commands are not sandboxed', isolated: 'Isolated Linux · commands use /workspace',
};
type Copy = { [K in keyof typeof en]: string };
export const attachWorkspaceText = defineMessages<string>("i18n/execution-workspace:attachWorkspaceText", {
  en:'Use this workspace',fr:'Utiliser cet espace',de:'Diesen Arbeitsbereich verwenden',es:'Usar este espacio',ar:'استخدام مساحة العمل هذه',sw:'Tumia eneo hili la kazi',sn:'Shandisa nzvimbo iyi',nd:'Sebenzisa indawo le yokusebenza',zu:'Sebenzisa le ndawo yokusebenza',
});
export const executionPolicyText=defineMessages<{inherit:string;limit:string;hint:string;exit:string;incomplete:string}>("i18n/execution-workspace:executionPolicyText", {
  en:{inherit:'Use the approved folder permissions',limit:'Limit this agent',hint:'A limit cannot create access. Local host approval is still required.',exit:'Exit code',incomplete:'Output is incomplete'},
  fr:{inherit:'Hériter des limites de l’hôte',limit:'Limiter cet agent',hint:'Une limite ne crée aucun accès. L’accord local reste nécessaire.',exit:'Code de sortie',incomplete:'Sortie incomplète'},
  de:{inherit:'Grenzen des gewählten Hosts übernehmen',limit:'Diesen Agenten begrenzen',hint:'Ein Limit erteilt keinen Zugriff. Lokale Genehmigung bleibt erforderlich.',exit:'Exitcode',incomplete:'Ausgabe unvollständig'},
  es:{inherit:'Heredar límites del host elegido',limit:'Limitar este agente',hint:'Un límite no concede acceso. Se requiere aprobación local.',exit:'Código de salida',incomplete:'Salida incompleta'},
  ar:{inherit:'وراثة حدود المضيف المحدد',limit:'تقييد هذا الوكيل',hint:'الحدود لا تمنح وصولًا. تظل موافقة المضيف المحلية مطلوبة.',exit:'رمز الخروج',incomplete:'المخرجات غير مكتملة'},
  sw:{inherit:'Tumia mipaka ya mwenyeji aliyechaguliwa',limit:'Weka mipaka ya wakala',hint:'Mipaka haitoi ufikiaji. Idhini ya ndani bado inahitajika.',exit:'Msimbo wa kutoka',incomplete:'Matokeo hayajakamilika'},
  sn:{inherit:'Tevedzera miganhu yemuchina wakasarudzwa',limit:'Ganhurira agent uyu',hint:'Muganhu haupi mvumo. Mvumo yemuchina ichiri kudiwa.',exit:'Kodhi yekubuda',incomplete:'Zvakabuda hazvina kukwana'},
  nd:{inherit:'Sebenzisa imikhawulo yomtshina okhethiweyo',limit:'Nciphisa i-agent le',hint:'Imikhawulo ayiphi imvumo. Imvumo yalapha isadingeka.',exit:'Ikhodi yokuphuma',incomplete:'Imiphumela ayiphelelanga'},
  zu:{inherit:'Sebenzisa imikhawulo yomshini okhethiwe',limit:'Nciphisa le-agent',hint:'Imikhawulo ayinikezi imvume. Imvume yalapha isadingeka.',exit:'Ikhodi yokuphuma',incomplete:'Imiphumela ayiphelele'},
});
export const executionNativeText = defineMessages<{choose:string;stop:string;access:string;preparing:string}>("i18n/execution-workspace:executionNativeText", {
  en:{choose:'Choose a local folder',stop:'Stop workspace access',access:'Folder access',preparing:'Preparing local access…'},
  fr:{choose:'Choisir un dossier local',stop:'Arrêter l’accès au dossier',access:'Accès au dossier',preparing:'Préparation de l’accès local…'},
  de:{choose:'Lokalen Ordner wählen',stop:'Ordnerzugriff beenden',access:'Ordnerzugriff',preparing:'Lokaler Zugriff wird vorbereitet…'},
  es:{choose:'Elegir carpeta local',stop:'Detener acceso a la carpeta',access:'Acceso a la carpeta',preparing:'Preparando acceso local…'},
  ar:{choose:'اختيار مجلد محلي',stop:'إيقاف الوصول إلى المجلد',access:'الوصول إلى المجلد',preparing:'جارٍ إعداد الوصول المحلي…'},
  sw:{choose:'Chagua folda ya ndani',stop:'Simamisha ufikiaji wa folda',access:'Ufikiaji wa folda',preparing:'Inaandaa ufikiaji wa ndani…'},
  sn:{choose:'Sarudza folda yemuno',stop:'Misa mvumo yefolda',access:'Mvumo yefolda',preparing:'Kugadzirira mvumo yemuno…'},
  nd:{choose:'Khetha ifolda yalapha',stop:'Misa ukufinyelela ifolda',access:'Ukufinyelela ifolda',preparing:'Kulungiselelwa ukufinyelela kwalapha…'},
  zu:{choose:'Khetha ifolda yalapha',stop:'Misa ukufinyelela ifolda',access:'Ukufinyelela ifolda',preparing:'Kulungiselelwa ukufinyelela kwalapha…'},
});
export const executionWorkspaceText = defineMessages<Copy>("i18n/execution-workspace:executionWorkspaceText", {
  en,
  fr: {label:'Espace de travail',none:'Aucun dossier hôte',help:'Sélectionnez un hôte connecté et approuvé localement. Aucun droit ni dossier du service n’est ajouté.',empty:'Aucun hôte approuvé. Lancez offgrid agent workspace start FOLDER puis actualisez.',unavailable:'Hôte sélectionné indisponible. Reconnectez-le ou choisissez un autre espace avant l’envoi.',unsupported:'Exécution native indisponible sur ce service. Aucun accès accordé.',refresh:'Actualiser les hôtes',read:'Lire les fichiers',edit:'Modifier les fichiers',commands:'Commandes du projet',local:'Hôte local · commandes non isolées',isolated:'Linux isolé · commandes dans /workspace'},
  de: {label:'Arbeitsordner',none:'Kein Hostordner',help:'Einen verbundenen, lokal genehmigten Host wählen. Dies erteilt keine Rechte und nutzt keinen Dienstordner.',empty:'Kein genehmigter Host verbunden. offgrid agent workspace start FOLDER starten, dann aktualisieren.',unavailable:'Gewählter Host nicht verfügbar. Vor dem Senden neu verbinden oder bewusst einen anderen Ordner wählen.',unsupported:'Native Ausführung auf diesem Dienst nicht verfügbar. Keine Rechte erteilt.',refresh:'Hosts aktualisieren',read:'Dateien lesen',edit:'Dateien bearbeiten',commands:'Projektbefehle',local:'Lokaler Host · Befehle nicht isoliert',isolated:'Isoliertes Linux · Befehle in /workspace'},
  es: {label:'Espacio de trabajo',none:'Sin carpeta del host',help:'Elige un host conectado y aprobado localmente. No concede permisos ni utiliza la carpeta del servicio.',empty:'No hay hosts aprobados. Ejecuta offgrid agent workspace start FOLDER y actualiza.',unavailable:'El host seleccionado no está disponible. Reconéctalo o elige otro espacio antes de enviar.',unsupported:'La ejecución nativa no está disponible en este servicio. No se concedió acceso.',refresh:'Actualizar hosts',read:'Leer archivos',edit:'Editar archivos',commands:'Comandos del proyecto',local:'Host local · comandos sin aislamiento',isolated:'Linux aislado · comandos en /workspace'},
  ar: {label:'مساحة العمل',none:'بلا مجلد مضيف',help:'اختر مضيفًا متصلًا ومعتمدًا محليًا. لا يمنح هذا صلاحيات ولا يستخدم مجلد الخدمة.',empty:'لا يوجد مضيف معتمد. شغّل offgrid agent workspace start FOLDER ثم حدّث القائمة.',unavailable:'المضيف المحدد غير متاح. أعد توصيله أو اختر مساحة أخرى صراحةً قبل الإرسال.',unsupported:'التنفيذ المحلي غير متاح في هذه الخدمة. لم يتم منح صلاحيات.',refresh:'تحديث المضيفين',read:'قراءة الملفات',edit:'تحرير الملفات',commands:'أوامر المشروع',local:'مضيف محلي · الأوامر غير معزولة',isolated:'Linux معزول · الأوامر داخل /workspace'},
  sw: {label:'Eneo la kazi',none:'Hakuna folda ya mwenyeji',help:'Chagua mwenyeji aliyeunganishwa na kuidhinishwa hapa. Hii haitoi ruhusa wala kutumia folda ya huduma.',empty:'Hakuna mwenyeji aliyeidhinishwa. Endesha offgrid agent workspace start FOLDER kisha onyesha upya.',unavailable:'Mwenyeji aliyechaguliwa hayupo. Unganisha tena au chagua eneo jingine kabla ya kutuma.',unsupported:'Utekelezaji wa ndani haupatikani kwenye huduma hii. Hakuna ruhusa iliyotolewa.',refresh:'Onyesha wenyeji upya',read:'Soma faili',edit:'Hariri faili',commands:'Amri za mradi',local:'Mwenyeji wa ndani · amri hazijatengwa',isolated:'Linux iliyotengwa · amri ndani ya /workspace'},
  sn: {label:'Nzvimbo yebasa',none:'Hapana folda yemuchina',help:'Sarudza muchina wakabatana uye wakatenderwa pano. Izvi hazvipi mvumo kana kushandisa folda yesevhisi.',empty:'Hapana muchina wakatenderwa. Mhanyisa offgrid agent workspace start FOLDER wobva wavandudza.',unavailable:'Muchina wakasarudzwa hauwanikwi. Batanidza zvakare kana kusarudza imwe nzvimbo usati watumira.',unsupported:'Kuitisa pamuchina hakuwanikwi pasevhisi iyi. Hapana mvumo yakapiwa.',refresh:'Vandudza michina',read:'Verenga mafaira',edit:'Gadzirisa mafaira',commands:'Mirairo yeprojekiti',local:'Muchina wemuno · mirairo haina kuparadzaniswa',isolated:'Linux yakaparadzaniswa · mirairo mu /workspace'},
  nd: {label:'Indawo yomsebenzi',none:'Akulafolda yomtshina',help:'Khetha umtshina oxhunyiweyo ovunywe lapha. Lokhu akuphi imvumo kumbe kusebenzise ifolda yesevisi.',empty:'Akulamtshina ovunyweyo. Sebenzisa offgrid agent workspace start FOLDER ubusuvuselela.',unavailable:'Umtshina okhethiweyo kawutholakali. Xhuma futhi kumbe ukhethe enye indawo ungakathumeli.',unsupported:'Ukusebenza emtshineni akutholakali kule sevisi. Akulamvumo enikiweyo.',refresh:'Vuselela imitshina',read:'Bala amafayela',edit:'Lungisa amafayela',commands:'Imilayo yeprojekithi',local:'Umtshina walapha · imilayo ayihlukaniswanga',isolated:'Linux ehlukanisiweyo · imilayo ku /workspace'},
  zu: {label:'Indawo yokusebenza',none:'Ayikho ifolda yomshini',help:'Khetha umshini oxhunyiwe ovunywe lapha. Lokhu akunikezi imvume noma kusebenzise ifolda yesevisi.',empty:'Awukho umshini ovunyelwe. Sebenzisa offgrid agent workspace start FOLDER bese uvuselela.',unavailable:'Umshini okhethiwe awutholakali. Xhuma futhi noma ukhethe enye indawo ngaphambi kokuthumela.',unsupported:'Ukusebenza emshinini akutholakali kule sevisi. Ayikho imvume enikeziwe.',refresh:'Vuselela imishini',read:'Funda amafayela',edit:'Hlela amafayela',commands:'Imiyalo yephrojekthi',local:'Umshini walapha · imiyalo ayihlukanisiwe',isolated:'Linux ehlukanisiwe · imiyalo ku /workspace'},
});
