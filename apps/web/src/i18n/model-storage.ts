import {defineMessages} from './catalog';

export const modelStorage = defineMessages<[string,string]>('i18n/model-storage:labels', {
  en:['Available on model drive','Size unavailable from source'],
  fr:['Disponible sur le disque des modèles','Taille indisponible à la source'],
  de:['Frei auf dem Modelllaufwerk','Quelle liefert keine Größe'],
  es:['Disponible en la unidad de modelos','La fuente no indica el tamaño'],
  ar:['المتاح على قرص النماذج','الحجم غير متاح من المصدر'],
  sw:['Nafasi kwenye hifadhi ya modeli','Ukubwa haupatikani kutoka kwenye chanzo'],
  sn:['Nzvimbo iripo padhiraivha yemamodheru','Saizi haisi kuwanikwa kubva kunobva faira'],
  nd:['Isikhala esikhona kudrayivu yamamodeli','Ubukhulu abutholakali emthonjeni'],
  zu:['Isikhala esitholakalayo kudrayivu yamamodeli','Usayizi awutholakali emthonjeni'],
});

export const downloadReviewText = defineMessages<[string,string,string,string,string]>('i18n/model-storage:review', {
  en: ["Checking files and disk space…","Free up {size} on the model drive to download.","Includes the vision projector.","File","Disk space isn’t checked by this service."],
  fr: ["Vérification des fichiers et de l’espace disque…","Libérez {size} sur le disque des modèles pour télécharger.","Le projecteur de vision est inclus.","Fichier","Ce service ne vérifie pas l’espace disque."],
  de: ["Dateien und Speicherplatz werden geprüft…","Gib für diesen Download {size} auf dem Modelllaufwerk frei.","Enthält den Bildprojektor.","Datei","Dieser Dienst prüft den Speicherplatz nicht."],
  es: ["Comprobando archivos y espacio en disco…","Libera {size} en el disco de modelos para descargar.","Incluye el proyector de visión.","Archivo","Este servicio no comprueba el espacio en disco."],
  ar: ["جارٍ فحص الملفات ومساحة القرص…","حرّر {size} على قرص النماذج للتنزيل.","يتضمن جهاز إسقاط الرؤية.","الملف","لا تفحص هذه الخدمة مساحة القرص."],
  sw: ["Inakagua faili na nafasi ya diski…","Futa nafasi ya {size} kwenye diski ya modeli ili kupakua.","Inajumuisha projekta ya picha.","Faili","Huduma hii haikagui nafasi ya diski."],
  sn: ["Kuongorora mafaira nenzvimbo padhiraivha…","Sunungura {size} padhiraivha yemamodheru kuti udhaunirodhe.","Inosanganisira purojekita yemifananidzo.","Faira","Sevhisi iyi haiongorori nzvimbo padhiraivha."],
  nd: ["Kuhlolwa amafayela lesikhala kudrayivu…","Vula isikhala esingu-{size} kudrayivu yamamodeli ukuze ulande.","Iqukethe iprojektha yezithombe.","Ifayela","Isevisi le kayihloli isikhala kudrayivu."],
  zu: ["Kuhlolwa amafayela nesikhala kudrayivu…","Khulula isikhala esingu-{size} kudrayivu yamamodeli ukuze ulande.","Ifaka iphrojektha yezithombe.","Ifayela","Le sevisi ayihloli isikhala kudrayivu."],
});
