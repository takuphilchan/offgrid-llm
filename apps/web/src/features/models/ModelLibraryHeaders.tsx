import type {ReactNode} from 'react';
import {SearchField} from '../../components/SearchField';
import {ModelMark} from '../../components/ModelMark';
import {useI18n} from '../../i18n';
import {modelLibrary} from '../../i18n/model-library';
import {modelComparison} from '../../i18n/model-comparison';

export function InventoryHeader({count,filter,setFilter,searchId,children}: {
  count:number; filter:string; setFilter:(value:string)=>void; searchId:string; children?:ReactNode;
}) {
  const {messages,locale} = useI18n();
  return <header className="installed-model-toolbar">
    <h2>{messages.models.installed} · {count}</h2>
    {count>0 && <SearchField id={searchId} className="model-installed-search" label={modelLibrary(locale).filterInstalled} value={filter} onChange={setFilter}/>}
    {children}
  </header>;
}

export function CatalogHeader({hasItems,filter,setFilter}: {hasItems:boolean;filter:string;setFilter:(value:string)=>void}) {
  const {locale} = useI18n();
  return <header className="installed-model-toolbar">
    <h2>{modelLibrary(locale).curated}</h2>
    {hasItems && <SearchField className="model-installed-search" label={modelComparison[locale].filter} value={filter} onChange={setFilter}/>}
  </header>;
}

export function HubHeader({hint}:{hint:string}) {
  const {messages}=useI18n();
  return <><div className="section-heading"><h2 id="model-search-title" className="model-search-source"><ModelMark hub/>{messages.modelSearch.title}</h2></div>
    <p className="model-search-hint">{hint}</p></>;
}
