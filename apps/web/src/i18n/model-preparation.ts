import {defineMessages} from './catalog';

export const modelPreparationText=defineMessages<{preparing:string;hint:string;ready:string;failed:string}>('i18n/model-preparation:modelPreparationText',{
 en:{preparing:'Preparing your model…',hint:'You can write your message while it loads. Loading from USB can take longer.',ready:'Model prepared',failed:'The model could not be prepared. Your draft is kept.'},
 fr:{preparing:'Préparation de votre modèle…',hint:'Vous pouvez rédiger votre message pendant le chargement. Celui-ci peut être plus long depuis une clé USB.',ready:'Modèle préparé',failed:'Le modèle n’a pas pu être préparé. Votre brouillon est conservé.'},
 de:{preparing:'Dein Modell wird vorbereitet…',hint:'Du kannst während des Ladens schreiben. Das Laden vom USB-Stick kann länger dauern.',ready:'Modell vorbereitet',failed:'Das Modell konnte nicht vorbereitet werden. Dein Entwurf bleibt erhalten.'},
 es:{preparing:'Preparando tu modelo…',hint:'Puedes escribir mientras se carga. La carga desde USB puede tardar más.',ready:'Modelo preparado',failed:'No se pudo preparar el modelo. Tu borrador se conserva.'},
 ar:{preparing:'جارٍ تجهيز النموذج…',hint:'يمكنك كتابة رسالتك أثناء التحميل. قد يستغرق التحميل من USB وقتًا أطول.',ready:'تم تجهيز النموذج',failed:'تعذّر تجهيز النموذج. تم الاحتفاظ بمسودتك.'},
 sw:{preparing:'Inaandaa modeli yako…',hint:'Unaweza kuandika ujumbe wakati inapakia. Kupakia kutoka USB kunaweza kuchukua muda zaidi.',ready:'Modeli imeandaliwa',failed:'Modeli haikuweza kuandaliwa. Rasimu yako imehifadhiwa.'},
 sn:{preparing:'Kugadzirira modhi yako…',hint:'Unogona kunyora meseji ichiri kurodha. Kurodha kubva paUSB kunogona kutora nguva yakareba.',ready:'Modhi yagadzirirwa',failed:'Modhi haina kukwanisa kugadzirirwa. Zvauri kunyora zvakachengetwa.'},
 nd:{preparing:'Kulungiswa imodeli yakho…',hint:'Ungabhala umlayezo ngesikhathi isalayisha. Ukulayisha ku-USB kungathatha isikhathi eside.',ready:'Imodeli isilungisiwe',failed:'Imodeli ayilungisekanga. Okusalungiswayo kugciniwe.'},
 zu:{preparing:'Kulungiswa imodeli yakho…',hint:'Ungabhala umlayezo ngesikhathi ilayisha. Ukulayisha ku-USB kungathatha isikhathi eside.',ready:'Imodeli isilungisiwe',failed:'Imodeli ayikwazanga ukulungiswa. Okusalungiswa kwakho kugciniwe.'},
});
