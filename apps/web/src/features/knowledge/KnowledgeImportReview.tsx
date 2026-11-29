import {useEffect,useRef,useState} from 'react';
import type {CollectionPolicy} from '../../api/collections';
import {useI18n} from '../../i18n';
import {CollectionDestination} from './CollectionDestination';
import {OCRLanguageChoice} from '../../components/OCRLanguageChoice';
import {DocumentFileIcon} from '../chat/DocumentFileIcon';

// Keep the selection in the page. Native picker focus and dismiss events can
// arrive after the file change, including after the next React paint.
export function KnowledgeImportReview({files,disabled,close,confirm,collection}:{files:File[];disabled:boolean;close:()=>void;confirm:(destination:CollectionPolicy,language?:string)=>void;collection:string}) {
 const {messages}=useI18n(),heading=useRef<HTMLHeadingElement>(null);
 const [destination,setDestination]=useState<CollectionPolicy>();
 const [language,setLanguage]=useState<string>();
 const submitted=useRef(false);
 useEffect(()=>{heading.current?.focus({preventScroll:true});heading.current?.scrollIntoView({block:'nearest'});},[]);
 return <section className="library-import-review" aria-label={messages.knowledge.add}>
  <h3 ref={heading} tabIndex={-1}>{messages.knowledge.add}</h3>
  <div className="library-import-review-body">
  <ul className="knowledge-import-selection">{files.map((file,index)=><li key={index}><DocumentFileIcon name={file.name}/><bdi>{file.name}</bdi></li>)}</ul>
  <CollectionDestination disabled={disabled} onChange={setDestination} files preferred={collection||'workspace'}/>
  {files.some(file=>/\.(pdf|png|jpe?g|tiff?)$/i.test(file.name))&&<OCRLanguageChoice disabled={disabled} value={language} onChange={setLanguage}/>}
  </div>
  <div className="history-dialog-actions">
   <button type="button" className="secondary-button" onClick={close}>{messages.models.cancel}</button>
   <button type="button" className="primary-button" disabled={disabled||!destination} onClick={()=>{if(!disabled&&destination&&!submitted.current){submitted.current=true;confirm(destination,language);}}}>{messages.knowledge.add}</button>
  </div>
 </section>;
}
