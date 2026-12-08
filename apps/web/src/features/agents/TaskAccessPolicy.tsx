import {useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import type {ComputerSession} from '../../api/client';
import {Icon} from '../../components/Icon';
import {UtilityPopover, type PopoverPlacement} from '../../components/UtilityPopover';
import {useI18n} from '../../i18n';
import {composerAccess} from '../../i18n/composer-access';
import desktopPolicyHelp from '../../i18n/desktop-policy-session.json';
import {approvalPolicyText,nativeAppFeedback,nativeAppError} from '../../i18n/native-app';
import {taskWorkspaceText} from '../../i18n/task-workspace';
import {taskAccessText} from '../../i18n/task-access';
import {taskDesktopText} from '../../i18n/task-desktop';
import {executionWorkspaceText} from '../../i18n/execution-workspace';
import {taskSessionAccessText} from '../../i18n/task-session-access';
import {ensureDesktopSessionAccess,revokeDesktopSessionAccess} from './desktopSessionAccess';
import {PrepareBrowserSites} from './PrepareBrowserSites';
import {ApprovalChoices,ApprovalSettings,approvalChoices} from './ApprovalChoices';
import {reviewPendingDesktop} from './TaskDesktopAccess';

export type TaskComputerPolicy = ComputerSession['approval_mode'];
export function taskComputerPolicy(value: string): TaskComputerPolicy {
  return value === 'ask_every_time' || value === 'scoped_changes' || value === 'full_task' ? value : 'full_task';
}

type Scope = 'desktop'|'selected_window';
export function TaskAccessPolicy({value,onChange,disabled,scope,onScopeChange,workspace,computer=true,folder,requestTarget,pending,reviewing,granted,grantedMode}:{
  value:TaskComputerPolicy; onChange:(value:TaskComputerPolicy)=>Promise<void>; disabled:boolean;
  scope:Scope; onScopeChange?:(scope:Scope)=>Promise<void>; workspace:string; computer?:boolean;
  folder?:ReactNode; requestTarget?:(target:HTMLDivElement|null)=>void; pending?:boolean; reviewing?:boolean; granted?:boolean; grantedMode?:TaskComputerPolicy;
}) {
  const {locale,messages}=useI18n(), copy=approvalPolicyText(locale), access=taskAccessText(locale);
  const session=taskSessionAccessText(locale), desktop=taskDesktopText(locale), menu=composerAccess[locale];
  const id=useId(), host=window.electron;
  const supportsSession=computer&&scope==='desktop'&&!!workspace&&!!host?.enableDesktopAccess&&!!host.getDesktopAccess;
  const [enabled,setEnabled]=useState(false),[sites,setSites]=useState<string[]>([]);
  const [changing,setChanging]=useState(false),[error,setError]=useState('');
  const [choosing,setChoosing]=useState(false);
  const [nativeView,setNativeView]=useState<'settings'|'busy'|'task'|'existing'>();
  const [taskMode,setTaskMode]=useState<TaskComputerPolicy>();
  const [panelOpen,setPanelOpen]=useState(false);
  const [settings,setSettings]=useState(false);
  const settingsLink=useRef<HTMLButtonElement>(null), backLink=useRef<HTMLButtonElement>(null);
  const restoreNavigationFocus=useRef(false);
  useLayoutEffect(()=>{
    if(!restoreNavigationFocus.current)return;
    (settings?backLink:settingsLink).current?.focus();
    restoreNavigationFocus.current=false;
  },[settings]);
  const navigate=(toSettings:boolean)=>{
    restoreNavigationFocus.current=true;
    setSettings(toSettings);
  };
  const feedback=nativeAppFeedback(locale);
  const explain=(reason:unknown)=>{
    const message=reason instanceof Error?reason.message:'';
    if(/session_active|input_in_use/.test(message))return menu.busy;
    return nativeAppError(locale,message,feedback.unavailable);
  };
  const nativeChoice=supportsSession&&host?.chooseDesktopPolicy;
  const deviceSettings=!!nativeChoice&&nativeView==='settings';
  const showSettings=settings||deviceSettings||!computer;
  const busyHost=nativeView==='busy';
  const taskActive=nativeView==='task';
  const locked=useRef(false);
  const pendingTarget=useRef<HTMLDivElement|null>(null);
  const attachRequest=useCallback((node:HTMLDivElement|null)=>{
    pendingTarget.current=node;requestTarget?.(node);
  },[requestTarget]);
  const closePanel=()=>{
    const panel=pendingTarget.current?.closest<HTMLElement>('[popover]');
    if(!panel?.matches(':popover-open'))return;
    panel.hidePopover();
    return panel.parentElement?.querySelector<HTMLButtonElement>('button[popovertarget]');
  };
  const mounted=useRef(false);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  useEffect(()=>{
    const inspectDesktop=supportsSession&&(panelOpen||value==='full_task');
    const inspectBrowser=panelOpen&&showSettings&&!!host?.getBrowserSessionAccess;
    if(changing||!inspectDesktop&&!inspectBrowser)return;
    let disposed=false, sequence=0, timer:ReturnType<typeof setTimeout>;
    const refresh=async()=>{
      // The browser dismisses the popover before React receives its toggle event.
      if(disposed||(panelOpen&&!pendingTarget.current?.closest('[popover]')?.matches(':popover-open')))return;
      const read=++sequence;
      clearTimeout(timer);
      let watch=panelOpen;
      try{
        const [local,browser]=await Promise.all([inspectDesktop?host?.getDesktopAccess?.():undefined,inspectBrowser?host?.getBrowserSessionAccess?.():undefined]);
        if(!disposed&&read===sequence){
          if(inspectDesktop){
            const current=!!local?.enabled&&local.workspace===workspace;
            setEnabled(current);
            watch=watch||current;
          }
          if(inspectBrowser)setSites(browser?.enabled&&browser.workspace===workspace&&browser.approvalMode===value?browser.origins??[]:[]);
        }
      }catch{if(!disposed&&read===sequence){setEnabled(false);setSites([]);}}
      finally{if(!disposed&&read===sequence&&watch&&(!host?.onComputerStatusChanged||inspectBrowser))timer=setTimeout(()=>void refresh(),2000);}
    };
    const unsubscribe=host?.onComputerStatusChanged?.(()=>void refresh());
    void refresh();return()=>{disposed=true;clearTimeout(timer);unsubscribe?.();};
  },[supportsSession,host,workspace,changing,value,panelOpen,showSettings]);
  const change=async(next:TaskComputerPolicy,nextScope=scope,dismiss=false)=>{
    if(locked.current)return;
    locked.current=true;setChanging(true);setError('');
    let acquired=false;
    let reopen:HTMLButtonElement|null|undefined;
    try{
      if(nextScope!==scope||next!==value&&next!=='full_task')await revokeDesktopSessionAccess();
      if(next==='full_task'&&nextScope==='desktop'&&nextScope===scope&&host?.enableDesktopAccess&&workspace){
        const before=await host.getDesktopAccess?.();
        if(!before?.enabled||before.workspace!==workspace){
          if(nativeChoice){
            // The grant may have expired while its menu was open. Route the
            // owner's Full selection to the same trusted chooser used on open.
            setEnabled(false);
            reopen=closePanel();
            return;
          }
          await ensureDesktopSessionAccess(workspace);
        }
        acquired=!(before?.enabled&&before.workspace===workspace);
        setEnabled(true);
      }else setEnabled(false);
      if(nextScope!==scope)await onScopeChange?.(nextScope);
      else await onChange(next);
      if(dismiss)closePanel()?.focus({preventScroll:true});
    }catch(reason){
      try{if(acquired){await revokeDesktopSessionAccess();setEnabled(false);}}
      catch(revokeError){reason=revokeError;}
      setError(explain(reason));
    }finally{locked.current=false;setChanging(false);reopen?.click();}
  };
  const openChooser=async(position:PopoverPlacement,openPanel:()=>void)=>{
    if(locked.current||!nativeChoice)return;
    setError('');
    if(pending||disabled){openPanel();return;}
    locked.current=true;setChoosing(true);
    let acquired=false;
    try{
      const {x,y,placement,width,maxHeight}=position;
      const result=await nativeChoice({workspace,mode:value,x,y,
        ...(host.desktopPolicyPlacementProtocol===1?{placement,width,maxHeight}:{})});
      const full=result.choice==='full_task'&&result.enabled&&result.workspace===workspace;
      acquired=full&&!result.reused;
      if(!mounted.current){
        if(acquired&&(await host?.getDesktopAccess?.())?.workspace===workspace)await revokeDesktopSessionAccess();
        return;
      }
      if(result.choice==='dismissed'){setEnabled(result.enabled&&result.workspace===workspace);return;}
      if(result.choice==='task'&&result.workspace!==workspace)throw Error('computer_scope_violation');
      if(result.choice==='settings'||result.choice==='busy'||result.choice==='existing'||result.choice==='task'){
        setNativeView(result.choice);
        setTaskMode(result.choice==='task'?result.approvalMode:undefined);
        setEnabled(result.enabled&&result.workspace===workspace);
        openPanel();return;
      }
      if(result.choice==='full_task'){
        if(!full)throw Error('computer_scope_violation');
        setEnabled(true);
      }else{
        if(result.choice!==value)await revokeDesktopSessionAccess();
        setEnabled(false);
      }
      await onChange(result.choice);
    }catch(reason){
      if(acquired)await revokeDesktopSessionAccess().catch(()=>{});
      if(mounted.current){setEnabled(false);setError(explain(reason));setNativeView(undefined);openPanel();}
    }finally{locked.current=false;if(mounted.current)setChoosing(false);}
  };
  const fullHelp=nativeChoice?desktopPolicyHelp[locale.toLowerCase() as keyof typeof desktopPolicyHelp]:requestTarget?menu.fullHelp:copy.fullHelp;
  const choices=approvalChoices(locale,fullHelp);
  const confirmed=computer&&(!supportsSession||value!=='full_task'||enabled);
  const selected=choices.find(choice=>choice.value===value)!.label;
  const working=!granted&&reviewing;
  const folderOnly=!computer&&!pending;
  const title=folderOnly?executionWorkspaceText[locale].label:access.title;
  const triggerText=granted?menu.granted:working?menu.reviewing:pending?taskWorkspaceText(locale).needsAccess:folderOnly?title:confirmed?selected:taskWorkspaceText(locale).needsAccess;
  const triggerStatus=granted?menu.taskGranted:working?desktop.working:triggerText;
  const statusId=id+'-status';
  const requestPending=pending&&!granted;
  const currentChoice=taskActive?taskMode:busyHost?undefined:confirmed?value:undefined;
  const stateNote=taskActive?menu.taskGranted:busyHost?menu.busy:disabled?access.selected:undefined;
  return <UtilityPopover label={title} triggerTooltip={false} externalOpen={choosing} triggerDescriptionId={triggerStatus!==title?statusId:undefined} trigger={<>{working?<span aria-hidden="true" className="access-review-indicator"/>:<Icon name={granted?'check':folderOnly?'folder':'shield'} size={16}/>}
    <span className="access-mode-label" id={triggerStatus===triggerText?statusId:undefined} role={triggerStatus===triggerText&&triggerStatus!==title?'status':undefined} aria-hidden={triggerStatus!==triggerText||undefined}>{triggerText}</span>
    {triggerStatus!==triggerText&&<span id={statusId} className="access-status-name" role="status">{triggerStatus}</span>}</>}
    onOpenRequest={granted?(_anchor,open)=>{setTaskMode(grantedMode);setNativeView('task');open();}:pending?(_anchor,open)=>{if(!reviewPendingDesktop(pendingTarget.current))open();}:nativeChoice?(anchor,open)=>void openChooser(anchor,open):undefined}
    onOpenChange={open=>{setPanelOpen(open);if(!open){setSettings(false);setNativeView(undefined);}}}
    preferredWidth={344} preferredHeight={!showSettings&&!pending?280:undefined} triggerClassName={'utility-button access-mode-trigger'+(pending&&!working&&!granted?' access-requested':'')+(working||granted?' access-in-progress':'')} className="task-access-policy" panelClassName="access-mode-panel">
    <div ref={attachRequest} className="access-pending-request" hidden={granted}/>
    {!requestPending&&!showSettings&&<>
    <ApprovalChoices id={id} locale={locale} fullHelp={fullHelp}
      selected={currentChoice} disabled={disabled||changing||busyHost||taskActive} onSelect={choice=>{
        if(confirmed&&choice===value)closePanel()?.focus({preventScroll:true});
        else void change(choice,scope,true);
      }}/>
    {stateNote&&<p className="access-session-state" role="status">{stateNote}</p>}
    <ApprovalSettings label={messages.nav.settings} buttonRef={settingsLink} onOpen={()=>navigate(true)}/>
    </>}
    <div className="access-resources" hidden={requestPending||!showSettings}>
    {settings&&!deviceSettings&&computer?<button type="button" className="access-nav access-back" ref={backLink} onClick={()=>navigate(false)}>
      <Icon name="chevron-left" size={14}/>{busyHost||taskActive?access.title:copy.title}
    </button>:<div className="access-section-title">{messages.nav.settings}</div>}
    {(taskActive||busyHost)&&<label className="field access-scope-field"><span>{menu.nextTasks}</span>
      <select disabled={disabled||changing} value={value} onChange={event=>void change(event.target.value as TaskComputerPolicy)}>
        {choices.map(choice=><option key={choice.value} value={choice.value} disabled={choice.value==='full_task'}>{choice.label}</option>)}
      </select>
    </label>}
    {scope==='selected_window'&&!onScopeChange&&<p>{desktop.window}</p>}
    {computer&&onScopeChange&&<label className="field access-scope-field"><span>{desktop.scope}</span><select disabled={disabled||changing} value={scope} onChange={event=>void change(value,event.target.value as Scope)}>
      <option value="desktop">{desktop.desktop}</option><option value="selected_window">{desktop.window}</option>
    </select></label>}
    {folder}
    {computer&&requestTarget&&host?.prepareBrowserSessionAccess&&value!=='ask_every_time'
      ?<PrepareBrowserSites workspace={workspace} policy={value} disabled={disabled||changing} sites={sites} onPrepared={setSites}/>
      :sites.length>0&&<div className="access-sites"><strong>{menu.sites}</strong>{sites.map(site=><bdi key={site}>{site}</bdi>)}</div>}
    {enabled&&<p className="task-session-access" role="status">{session.ready}</p>}
    {(enabled||sites.length>0)&&<button type="button" className="text-button" disabled={changing} onClick={async()=>{
      if(locked.current)return;locked.current=true;setChanging(true);setError('');
      try{await revokeDesktopSessionAccess();setEnabled(false);setSites([]);closePanel()?.focus({preventScroll:true});}
      catch(reason){setError(explain(reason));}
      finally{locked.current=false;setChanging(false);}
    }}>{enabled?session.revoke:nativeAppFeedback(locale).stop}</button>}
    {!requestTarget&&scope==='desktop'&&!supportsSession&&<p className="workspace-secondary">{desktop.hint}</p>}
    {supportsSession&&value==='full_task'&&!requestTarget&&<>{!enabled&&<p className="task-session-access" role="status">{session.disabled}</p>}<p className="workspace-secondary">{session.hint}</p></>}
    </div>
    {error&&<p role="alert">{error}</p>}
  </UtilityPopover>;
}
