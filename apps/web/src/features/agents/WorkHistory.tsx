import {useEffect, useRef, useState} from 'react';
import {api, type WorkItem, type WorkPage} from '../../api/client';
import {useI18n} from '../../i18n';
import {activityText} from '../../i18n/activity';
import {attentionWorkText} from '../../i18n/known-work';
import {workspaceAudit} from '../../i18n/workspace-audit';
import {useTaskStatus} from './useTaskStatus';
import {HistoryToolbar} from '../../components/HistoryToolbar';
import {HistoryItemActions} from '../../components/HistoryItemActions';
import {HistoryDeleteDialog, type HistoryItem} from '../../components/HistoryDeleteDialog';
import {EmptyState, ScopedNotice} from '../../components/WorkspacePresentation';
import {useWorkspaceState} from '../../lib/workspace-context';
import {useWorkspaceRefresh} from '../../lib/workspace-refresh';
import {workChangedEvent, type WorkChange} from '../../lib/work-changes';
import type {WorkBucket} from '../../lib/work-state';
import {workBucket} from '../../lib/work-state';
import {useKnownWork, useWorkActions} from '../../lib/active-work';
import {WorkLinks} from '../../components/WorkLinks';
import {knownWorkText} from '../../i18n/known-work';
import {activityArchive} from '../../i18n/activity-archive';
import {ConfirmDialog} from '../../components/ConfirmDialog';
import {activityEmpty} from '../../i18n/activity-empty';
import {workspaceRefinement} from '../../i18n/workspace-refinement';

type Bucket = WorkBucket | 'all' | 'archived';
const locationBucket = () => window.location.hash.match(/^#\/activity\/(attention|running|history|all|archived)$/)?.[1] as Bucket | undefined;

/** Only metadata is paged. The inspector separately reads the selected job. */
export function WorkHistory({active}: {active: boolean}) {
  const {locale,messages:text, language}=useI18n(), copy=activityText(locale), status=useTaskStatus();
  const archiveCopy=activityArchive(locale);
  const [archiving,setArchiving]=useState<WorkItem | null>(null);
  const work=useWorkActions(), known=useKnownWork();
  const [choice,setChoice]=useWorkspaceState<Bucket>('activity.summary.filter',locationBucket() ?? 'all');
  const [query,setQuery]=useWorkspaceState('activity.summary.query','');
  const [page,setPage]=useState<WorkPage>();
  const [rows,setRows]=useState<WorkItem[]>([]);
  const [busy,setBusy]=useState(true), [collecting,setCollecting]=useState(false), [error,setError]=useState('');
  const [cleanup,setCleanup]=useState<{kind:'tasks'|'archive'; items:HistoryItem[]} | null>(null);
  const read=useRef<AbortController | null>(null), review=useRef<AbortController | null>(null), epoch=useRef(0);
  const expanded=useRef(false);
  const mutationTimer=useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const filter=choice;
  const latest=useRef({filter,query,active}); latest.current={filter,query,active};
  const refresh = async (cursor?: string) => {
    clearTimeout(mutationTimer.current);
    if (!latest.current.active) return;
    read.current?.abort();
    const controller=new AbortController(); read.current=controller;
    const revision=++epoch.current;
    const token=work.beginSummary();
    setBusy(true);
    try {
      const next=await api.workSummary({query:latest.current.query,bucket:latest.current.filter,cursor,limit:20},controller.signal);
      if(controller.signal.aborted || revision!==epoch.current) return;
      expanded.current=!!cursor;
      work.acceptSummary(token,next.counts);
      setPage(next);setRows(previous=>cursor ? [...previous,...next.items.filter(item=>!previous.some(old=>old.id===item.id))] : next.items);setError('');
    } catch(reason) {if(!controller.signal.aborted && revision===epoch.current) setError(reason instanceof Error ? reason.message : text.common.error);}
    finally {if(read.current===controller){read.current=null;setBusy(false);}}
  };
  useEffect(()=>{
    setRows([]);setPage(undefined);setBusy(true);
    const timer=setTimeout(()=>void refresh(),150);
    return()=>{clearTimeout(timer);epoch.current++;read.current?.abort();review.current?.abort();};
  },[filter,query]);
  useEffect(()=>{
    const changed=()=>{const next=locationBucket();if(next)setChoice(next);};
    changed();
    const mutation=(event:Event)=>{
      const change=(event as CustomEvent<WorkChange>).detail;
      epoch.current++;read.current?.abort();
      setRows(current=>current.flatMap(row=>row.id!==change.id?[row]:change.deleted || change.archived!==undefined?[]:[{...row,status:change.status??row.status,deletable:false}]));
      clearTimeout(mutationTimer.current);mutationTimer.current=setTimeout(()=>void refresh(),150);
    };
    window.addEventListener('hashchange',changed);window.addEventListener(workChangedEvent,mutation);
    // Poll only the current bounded first page; don't collapse an expanded list.
    const timer=setInterval(()=>{if(!read.current && !review.current && !expanded.current && !document.hidden) void refresh();},10000);
    return()=>{clearInterval(timer);clearTimeout(mutationTimer.current);epoch.current++;read.current?.abort();review.current?.abort();window.removeEventListener('hashchange',changed);window.removeEventListener(workChangedEvent,mutation);};
  },[]);
  const previouslyActive = useRef(active);
  useEffect(() => {
    if (active && !previouslyActive.current && !expanded.current) void refresh();
    previouslyActive.current = active;
  }, [active]);
  useWorkspaceRefresh(async()=>{await refresh();});
  const collect = async (kind:'tasks'|'archive') => {
    if(review.current)return;
    const controller=new AbortController();review.current=controller;setCollecting(true);setError('');
    const selection={...latest.current};
    try {
      const items=new Map<string,HistoryItem>();let cursor:string|undefined;let scanned=0;
      do {
        const next=await api.workSummary({bucket:selection.filter,query:selection.query,cursor,limit:100},controller.signal);
        if(controller.signal.aborted)return;
        scanned+=next.items.length;
        if(scanned>5000)throw Error(copy.tooLarge);
        for (const item of next.items) {
          const eligible = kind === 'archive' ? item.archivable && !item.archived_at && workBucket(item.status) === 'history' : item.deletable;
          if (eligible) items.set(item.id,{id:item.id,label:item.title});
        }
        if(next.has_more && (!next.next_cursor || cursor===next.next_cursor))throw Error(copy.changed);
        cursor=next.has_more?next.next_cursor:undefined;
      } while(cursor);
      if(items.size)setCleanup({kind,items:[...items.values()]});else await refresh();
    } catch(reason){if(!controller.signal.aborted)setError(reason instanceof Error?reason.message:text.common.error);}
    finally{if(review.current===controller){review.current=null;setCollecting(false);}}
  };
  const chats=known.entries.filter(entry=>entry.kind==='chat' && workBucket(entry.status,entry.stale)!=='history');
  const counts=known.counts ? {...known.counts} : undefined;
  if(counts)for(const chat of chats){counts.all++;counts[workBucket(chat.status,chat.stale)]++;}
  const visibleChats=chats.filter(chat=>(filter==='all'||workBucket(chat.status,chat.stale)===filter)&&chat.title.toLocaleLowerCase(language).includes(query.trim().toLocaleLowerCase(language)));
  const names={attention:attentionWorkText[locale],running:text.recovery.running,history:workspaceAudit(locale).history,all:workspaceAudit(locale).allWork,archived:archiveCopy.archived};
  const empty=activityEmpty(locale);
  const hasArchive=(counts?.archived ?? 0)>0;
  const showArchiveHint=hasArchive && !counts?.all && filter!=='archived';
  const canArchiveFinished=(page?.archivable_history_count ?? rows.filter(item=>item.archivable && !item.archived_at && workBucket(item.status)==='history').length)>0;
  const choose=(value:Bucket)=>{setChoice(value);window.history.replaceState(null,'',`#/activity/${value}`);};
  const emptyTitle=query.trim()?text.history.noMatches:filter==='all'&&!counts?.all&&!hasArchive?text.agentRuntime.noTasks:empty[filter];
  return <section className="task-list work-history" aria-label={text.agentRuntime.history}>
    <h2 className="sr-only">{text.agentRuntime.history}</h2>
    <div className="work-state-filters" role="group" aria-label={text.nav.activity}>{(['attention','running','history','all','archived'] as const).filter(value=>value!=='archived'||page?.counts.archived!==undefined).map(value=><button key={value} className="secondary-button" aria-pressed={filter===value} onClick={()=>{setChoice(value);window.history.replaceState(null,'',`#/activity/${value}`);}}>{names[value]} <span>{counts?.[value] ?? (value==='archived'?0:'—')}</span></button>)}</div>
    <HistoryToolbar visibleClear query={query} onQuery={setQuery} searchLabel={text.history.searchTasks} title={text.agentRuntime.history} count={(counts?.all ?? 0)+(counts?.archived ?? 0)} busy={busy || collecting} refresh={()=>void refresh()} clear={()=>void collect('tasks')} clearLabel={copy.review} clearDisabled={!page?.removable_count || !!error} protection={text.history.protectedTasks}
      archive={canArchiveFinished && !error ? {label:archiveCopy.bulk,review:()=>void collect('archive')} : undefined}/>
    {collecting && <p role="status">{copy.preparing}</p>}
    {error && <ScopedNotice kind="error" action={<button className="text-button" onClick={()=>void refresh()}>{text.common.retry}</button>}>{error}</ScopedNotice>}
    {!rows.length && !visibleChats.length && !error && (busy ? <p role="status">{text.common.loading}</p> : <EmptyState className="work-history-empty" title={emptyTitle}
      description={!query.trim()&&showArchiveHint?empty.archiveHint:undefined}
      action={query.trim()?<button className="text-button" onClick={()=>setQuery('')}>{workspaceRefinement[locale].clear}</button>
        :showArchiveHint?<a className="text-button" href="#/activity/archived">{archiveCopy.archived} <span>{counts?.archived}</span></a>
        :counts?.all&&filter!=='all'?<button className="text-button" onClick={()=>choose('all')}>{names.all}</button>
        :<a className="text-button" href="#/chat">{text.nav.chat}</a>}/>)}
    {!!visibleChats.length && <section className="activity-known-chats"><p className="workspace-secondary">{knownWorkText[locale].scope}</p><WorkLinks entries={visibleChats}/></section>}
    <ul>{rows.map(item=><li className="task-history-row" key={item.id}>
      <a className="task-list-item" href={`#/activity/task/${item.id}`} title={item.title}><span>{item.title}</span><small>{status(item.status,item.outcome)}</small><time dateTime={item.created_at}>{new Date(item.created_at).toLocaleDateString(language)}</time></a>
      <HistoryItemActions title={item.title} label={text.history.deleteTask} disabled={!item.deletable || busy} protection={item.protection==='canonical_work'?archiveCopy.conversation:copy.protection(item.protection)} onDelete={()=>setCleanup({kind:'tasks',items:[{id:item.id,label:item.title}]})}>
        {item.archivable && <button className="text-button" disabled={busy} onClick={event=>{event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover();setArchiving(item);}}>{item.archived_at?archiveCopy.restore:archiveCopy.archive}</button>}
      </HistoryItemActions>
    </li>)}</ul>
    {page?.has_more && <button className="text-button task-show-more" disabled={busy} onClick={()=>void refresh(page.next_cursor)}>{text.history.showMore}</button>}
    {cleanup && <HistoryDeleteDialog items={cleanup.items} kind={cleanup.kind} remove={cleanup.kind==='archive'?id=>api.archiveJob(id,true):api.deleteJob} onClose={()=>setCleanup(null)} onDeleted={ids=>{setRows(current=>current.filter(item=>!ids.includes(item.id)));void refresh();}}/>}
    {archiving && <ConfirmDialog tone="neutral" title={archiving.archived_at?archiveCopy.restore:archiveCopy.archive} body={`${archiving.title}\n\n${archiveCopy.body}`} confirmLabel={archiving.archived_at?archiveCopy.restore:archiveCopy.archive} close={()=>setArchiving(null)} confirm={async()=>{await api.archiveJob(archiving.id,!archiving.archived_at);await refresh();}}/>}
  </section>;
}
