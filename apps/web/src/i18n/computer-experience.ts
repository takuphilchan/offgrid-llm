import { defineMessages } from './catalog';
import originalCopy from './computer-experience.json' with {type:'json'};
const copy = defineMessages('i18n/computer-experience:copy', originalCopy);
import type {LocaleCode} from './index';
import {nativeAppText} from './native-app';
import {documentActionLabel} from './document-workflow';
export const computerExperience = (locale: LocaleCode) => copy[locale];
export const browserSourceText = defineMessages('i18n/computer-experience:browserSourceText', {
 en: {source:'Page read by OffGrid', blocked:'Sites blocked in this session', hint:'If the page is missing information, start a new browser session and enter the sites you need under Additional sites.', forecast:'Include forecast data from'},
 fr: {source:'Page lue par OffGrid', blocked:'Sites bloqués pendant cette session', hint:'S’il manque des informations, ouvrez une nouvelle session du navigateur et indiquez les sites nécessaires dans Sites supplémentaires.', forecast:'Inclure les données météo de'},
 es: {source:'Página leída por OffGrid', blocked:'Sitios bloqueados en esta sesión', hint:'Si falta información, inicia otra sesión del navegador e introduce los sitios necesarios en Sitios adicionales.', forecast:'Incluir los datos meteorológicos de'},
 de: {source:'Von OffGrid gelesene Seite', blocked:'In dieser Sitzung blockierte Websites', hint:'Falls Informationen fehlen, starte eine neue Browsersitzung und trage die benötigten Websites unter Weitere Websites ein.', forecast:'Wetterdaten einbeziehen von'},
 ar: {source:'الصفحة التي قرأها OffGrid', blocked:'المواقع المحظورة في هذه الجلسة', hint:'إذا كانت بعض المعلومات مفقودة، فابدأ جلسة تصفح جديدة وأدخل المواقع المطلوبة ضمن المواقع الإضافية.', forecast:'تضمين بيانات الطقس من'},
 sw: {source:'Ukurasa uliosomwa na OffGrid', blocked:'Tovuti zilizozuiwa katika kipindi hiki', hint:'Ikiwa baadhi ya taarifa hazionekani, anza kipindi kipya cha kivinjari na uweke tovuti unazohitaji chini ya Tovuti za ziada.', forecast:'Jumuisha data ya utabiri wa hali ya hewa kutoka'},
 sn: {source:'Peji rakaverengwa neOffGrid', blocked:'Masaiti avharwa muchikamu chino', hint:'Kana paine mashoko asipo, tanga chikamu chitsva chebhurawuza woisa masaiti aunoda pasi peMamwe masaiti.', forecast:'Sanganisira mashoko emamiriro ekunze anobva ku'},
 nd: {source:'Ikhasi elibalwe yi-OffGrid', blocked:'Amasayithi avinjiweyo kulesi sikhathi', hint:'Nxa kulolwazi olungekhoyo, qala iseshini entsha yesiphequluli ufake amasayithi owadingayo ngaphansi kokuthi Amanye amasayithi.', forecast:'Faka idatha yesibikezelo somkhathi evela ku'},
 zu: {source:'Ikhasi elifundwe yi-OffGrid', blocked:'Amasayithi avinjiwe kule seshini', hint:'Uma kukhona ulwazi olungekho, qala iseshini entsha yesiphequluli bese ufaka amasayithi owadingayo ngaphansi kokuthi Amanye amasayithi.', forecast:'Faka idatha yesibikezelo sezulu evela ku'}
});
const transferLabels = defineMessages<readonly [string,string]>("i18n/computer-experience:transferLabels", {
 en:['Download file','Attach selected file'], fr:['Télécharger le fichier','Joindre le fichier sélectionné'],
 de:['Datei herunterladen','Ausgewählte Datei anhängen'], es:['Descargar archivo','Adjuntar archivo seleccionado'],
 ar:['تنزيل ملف','إرفاق الملف المحدد'], sw:['Pakua faili','Ambatisha faili iliyochaguliwa'],
 sn:['Dhaunirodha faira','Batanidza faira rasarudzwa'], nd:['Dawuniloda ifayela','Namathisela ifayela elikhethiweyo'],
 zu:['Landa ifayela','Namathisela ifayela elikhethiwe']
});
const captureLabels = defineMessages<string>("i18n/computer-experience:captureLabels", {
 en:'Inspect current view',fr:'Inspecter la vue actuelle',de:'Aktuelle Ansicht prüfen',es:'Inspeccionar la vista actual',
 ar:'فحص العرض الحالي',sw:'Kagua mwonekano wa sasa',sn:'Ongorora zvinoonekwa',nd:'Hlola okubonakalayo',zu:'Hlola okubonakalayo'
});
export function browserActionLabel(locale: LocaleCode, name: string) {
 const document = documentActionLabel(locale, name);
 if (document) return document;
 const native = ['computer_observe','computer_replace_text','computer_activate','computer_verify'].indexOf(name);
 if(native>=0)return nativeAppText(locale).actions[native];
 if(name==='computer_set_checked')return copy[locale].actions[6];
 if(name==='computer_verify_checked')return defineMessages<string>("i18n/computer-experience:inline1", {en:'Verify checkbox state',fr:'Vérifier la case',de:'Kontrollkästchen prüfen',es:'Verificar la casilla',ar:'التحقق من حالة مربع الاختيار',sw:'Thibitisha hali ya kisanduku',sn:'Simbisa mamiriro ebhokisi',nd:'Qinisekisa isimo sebhokisi',zu:'Qinisekisa isimo sebhokisi'})[locale];
 if(name==='computer_shortcut')return defineMessages<string>("i18n/computer-experience:inline2", {en:'Use application shortcut',fr:'Utiliser un raccourci',de:'Anwendungskürzel verwenden',es:'Usar atajo de la aplicación',ar:'استخدام اختصار التطبيق',sw:'Tumia njia ya mkato',sn:'Shandisa nzira pfupi',nd:'Sebenzisa indlela enqamulelayo',zu:'Sebenzisa isinqamuleli'})[locale];
 if(name==='browser_download')return transferLabels[locale][0];
 if(name==='browser_upload')return transferLabels[locale][1];
 if(name==='browser_capture')return captureLabels[locale];
 if(name==='browser_inspect'||name==='browser_search')return copy[locale].actions[0];
 const tabIndex=['browser_tabs','browser_tab_open','browser_tab_select','browser_tab_close'].indexOf(name);
 if(tabIndex>=0)return copy[locale].tabActions[tabIndex];
 const index = ['browser_observe','browser_navigate','browser_fill','browser_click','browser_verify','browser_select','browser_set_checked'].indexOf(name);
 return index < 0 ? name : copy[locale].actions[index];
}
