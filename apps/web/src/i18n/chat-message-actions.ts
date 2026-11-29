import {defineMessages} from './catalog';

export const chatMessageActions = defineMessages<{edit:string; again:string; hint:string; image:string; use:string; get:string}>('i18n/chat-message-actions:actions', {
  en:{edit:'Edit message',again:'Send again',hint:'Send the revision as a new message in this chat.',image:'This model can’t read images.',use:'Use {model}',get:'Get an image model'},
  fr:{edit:'Modifier le message',again:'Renvoyer',hint:'Envoyez la version modifiée comme nouveau message dans cette discussion.',image:'Ce modèle ne peut pas lire les images.',use:'Utiliser {model}',get:'Obtenir un modèle de vision'},
  de:{edit:'Nachricht bearbeiten',again:'Erneut senden',hint:'Die Änderung wird als neue Nachricht in diesem Chat gesendet.',image:'Dieses Modell kann keine Bilder lesen.',use:'{model} verwenden',get:'Bildmodell beziehen'},
  es:{edit:'Editar mensaje',again:'Volver a enviar',hint:'Envía la revisión como un mensaje nuevo en este chat.',image:'Este modelo no puede leer imágenes.',use:'Usar {model}',get:'Obtener un modelo de visión'},
  ar:{edit:'تعديل الرسالة',again:'إرسال مجددًا',hint:'أرسل النص المعدّل كرسالة جديدة في هذه المحادثة.',image:'لا يستطيع هذا النموذج قراءة الصور.',use:'استخدام {model}',get:'الحصول على نموذج للصور'},
  sw:{edit:'Hariri ujumbe',again:'Tuma tena',hint:'Tuma marekebisho kama ujumbe mpya katika mazungumzo haya.',image:'Muundo huu hauwezi kusoma picha.',use:'Tumia {model}',get:'Pata muundo wa picha'},
  sn:{edit:'Gadzirisa meseji',again:'Tumira zvakare',hint:'Tumira zvawagadzirisa semeseji itsva muhurukuro ino.',image:'Modhi iyi haigoni kuverenga mifananidzo.',use:'Shandisa {model}',get:'Tora modhi yemifananidzo'},
  nd:{edit:'Hlela umlayezo',again:'Thumela futhi',hint:'Thumela okulungisiweyo njengomlayezo omutsha kule ingxoxo.',image:'Imodeli le kayenelisi ukufunda imifanekiso.',use:'Sebenzisa {model}',get:'Thola imodeli yemifanekiso'},
  zu:{edit:'Hlela umlayezo',again:'Thumela futhi',hint:'Thumela okulungisiwe njengomlayezo omusha kule ngxoxo.',image:'Le modeli ayikwazi ukufunda izithombe.',use:'Sebenzisa {model}',get:'Thola imodeli yezithombe'},
});
