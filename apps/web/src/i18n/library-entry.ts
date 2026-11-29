import {defineMessages} from './catalog';

export const libraryFirst=defineMessages<{title:string;hint:string}>('i18n/library-entry:first',{
 en:{title:'Add your first document',hint:'Choose a file or drop it here to read it and ask questions in Chat.'},
 fr:{title:'Ajoutez votre premier document',hint:'Choisissez un fichier ou déposez-le ici pour le lire et poser des questions dans la discussion.'},
 de:{title:'Erstes Dokument hinzufügen',hint:'Datei auswählen oder hier ablegen, um sie zu lesen und im Chat Fragen zu stellen.'},
 es:{title:'Añade tu primer documento',hint:'Elige un archivo o suéltalo aquí para leerlo y hacer preguntas en el chat.'},
 ar:{title:'أضف مستندك الأول',hint:'اختر ملفًا أو أفلته هنا لقراءته وطرح أسئلة عنه في المحادثة.'},
 sw:{title:'Ongeza hati yako ya kwanza',hint:'Chagua faili au idondoshe hapa ili kuisoma na kuuliza maswali kwenye mazungumzo.'},
 sn:{title:'Wedzera gwaro rako rekutanga',hint:'Sarudza faira kana kuridonhedza pano kuti uriverenge uye ubvunze mibvunzo muhurukuro.'},
 nd:{title:'Faka umbhalo wakho wokuqala',hint:'Khetha ifayela kumbe ulidonsele lapha ukuze ulibale njalo ubuze imibuzo engxoxweni.'},
 zu:{title:'Faka idokhumenti yakho yokuqala',hint:'Khetha ifayela noma ulibeke lapha ukuze ulifunde futhi ubuze imibuzo engxoxweni.'},
});

export const libraryEntry = defineMessages<{drop:string; pending:string}>('i18n/library-entry:entry',{
  en:{drop:'Drop documents here',pending:'Your files are ready. Enable document search above to continue.'},
  fr:{drop:'Déposez vos documents ici',pending:'Vos fichiers sont prêts. Activez la recherche de documents ci-dessus pour continuer.'},
  de:{drop:'Dokumente hier ablegen',pending:'Ihre Dateien sind bereit. Aktivieren Sie oben die Dokumentensuche, um fortzufahren.'},
  es:{drop:'Suelta los documentos aquí',pending:'Tus archivos están listos. Activa la búsqueda de documentos arriba para continuar.'},
  ar:{drop:'أفلت المستندات هنا',pending:'ملفاتك جاهزة. فعّل البحث في المستندات أعلاه للمتابعة.'},
  sw:{drop:'Dondosha hati hapa',pending:'Faili zako ziko tayari. Washa utafutaji wa hati hapo juu ili kuendelea.'},
  sn:{drop:'Donhedza magwaro pano',pending:'Mafaira ako agadzirira. Batidza kutsvaga magwaro pamusoro kuti uenderere mberi.'},
  nd:{drop:'Donsela imibhalo lapha',pending:'Amafayela akho aselungile. Vula ukusesha imibhalo phezulu ukuze uqhubeke.'},
  zu:{drop:'Beka amadokhumenti lapha',pending:'Amafayela akho aselungile. Vula ukusesha amadokhumenti ngenhla ukuze uqhubeke.'},
});
