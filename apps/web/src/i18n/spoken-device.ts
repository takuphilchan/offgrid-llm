import {defineMessages} from './catalog';
import type {LocaleCode} from './index';

// Short labels for independently observed work, including partially available
// providers. Values on either side of a label come from the tool receipt.
const labels=defineMessages<readonly string[]>('i18n/spoken-device:labels',{
  en:['Saved on disk','Reopened and checked in the editor','Editor reopen unconfirmed','Unavailable','Which one?','Highest hourly rain chance','Partial forecast','Market close','Previous close','Checked at','Opened','Editor reopen unavailable','Editor open requested'],
  fr:['Enregistré sur le disque','Rouvert et vérifié dans l’éditeur','Réouverture non confirmée','Indisponible','Lequel ?','Probabilité horaire de pluie la plus élevée','Prévisions partielles','Clôture du marché','Clôture précédente','Vérifié à','Ouvert','Réouverture indisponible','Ouverture demandée dans l’éditeur'],
  de:['Auf dem Datenträger gespeichert','Im Editor erneut geöffnet und geprüft','Erneutes Öffnen unbestätigt','Nicht verfügbar','Welche Auswahl?','Höchste stündliche Regenwahrscheinlichkeit','Unvollständige Vorhersage','Börsenschluss','Vorheriger Schlusskurs','Geprüft um','Geöffnet','Erneutes Öffnen nicht verfügbar','Öffnen im Editor angefordert'],
  es:['Guardado en disco','Reabierto y comprobado en el editor','Reapertura sin confirmar','No disponible','¿Cuál?','Probabilidad de lluvia por hora más alta','Pronóstico parcial','Cierre del mercado','Cierre anterior','Consultado a las','Abierto','Reapertura no disponible','Apertura solicitada en el editor'],
  ar:['تم الحفظ على القرص','أُعيد فتحه والتحقق منه في المحرر','لم يتأكد فتحه في المحرر','غير متاح','أيّ خيار؟','أعلى احتمال للمطر خلال ساعة','توقعات جزئية','إغلاق السوق','الإغلاق السابق','وقت التحقق','تم الفتح','إعادة الفتح غير متاحة','طُلب الفتح في المحرر'],
  sw:['Imehifadhiwa kwenye diski','Imefunguliwa tena na kuhakikiwa kwenye kihariri','Kufunguliwa tena hakujathibitishwa','Haipatikani','Ipi?','Uwezekano mkubwa zaidi wa mvua kwa saa','Utabiri haujakamilika','Soko lilipofungwa','Bei ya kufunga iliyotangulia','Ilikaguliwa saa','Imefunguliwa','Kufungua tena hakupatikani','Kifurushi kimeomba faili ifunguliwe katika kihariri'],
  sn:['Zvachengetwa padhisiki','Zvavhurwazve uye zvaongororwa mupepeti','Kuvhurazve hakuna kusimbiswa','Hazviwanikwi','Ndeipi?','Mukana mukuru wemvura paawa','Fungidziro haina kukwana','Pamusika pakavharwa','Mutengo wekupedzisira musika pawakavharwa kare','Nguva yekutarisa','Zvavhurwa','Kuvhurazve hakuwanikwi','Pakumbirwa kuvhura faira mupepeti'],
  nd:['Kugcinwe kudiski','Kuvulwe futhi kwahlolwa kumhleli','Ukuvula futhi akuqinisekiswanga','Akutholakali','Yikuphi?','Ithuba elikhulu lezulu ngehola','Isibikezelo asiphelelanga','Ukuvalwa kwemakethe','Intengo yokuvala edluleyo','Kuhlolwe ngo','Kuvuliwe','Ukuvula futhi akutholakali','Kucelwe ukuvula ifayela kumhleli'],
  zu:['Kulondolozwe kudiski','Kuvulwe kabusha kwahlolwa kumhleli','Ukuvula kabusha akuqinisekisiwe','Akutholakali','Yikuphi?','Amathuba emvula aphezulu ngehora','Isibikezelo esingaphelele','Ukuvalwa kwemakethe','Intengo yokuvala eyedlule','Kuhlolwe ngo','Kuvuliwe','Ukuvula kabusha akutholakali','Kucelwe ukuvula ifayela kumhleli']
});

export function spokenDeviceText(locale:LocaleCode){
  const [saved,reopened,unconfirmed,unavailable,which,chance,partial,close,previous,checked,opened,reopenUnavailable,openRequested]=labels[locale];
  return {saved,reopened,unconfirmed,unavailable,which,chance,partial,close,previous,checked,opened,reopenUnavailable,openRequested};
}
