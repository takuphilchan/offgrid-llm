'use strict';
// Presentation only: no requests, workspace mutation, or privileged IPC.
(() => {
  const root = document.documentElement;
  root.dataset.workspaceBooting = '';
  const app = document.getElementById('root');
  if (app) { app.inert = true; app.setAttribute('aria-hidden','true'); }
  const surface = document.createElement('div');
  surface.id = 'workspace-startup';
  surface.dataset.startupState = 'loading';
  surface.innerHTML = `<section class="startup-content" tabindex="-1">
    <header class="startup-brand"><span class="startup-emblem"><svg aria-hidden="true" viewBox="8 8 48 48" fill="none" stroke="currentColor" stroke-width="3.25" stroke-linecap="round" stroke-linejoin="round"><path d="M32 14 15 22.5 32 31l17-8.5L32 14Z"/><path d="m15 32 17 8.5L49 32"/><path d="m15 41.5 17 8.5 17-8.5"/></svg></span><span>OffGrid</span></header>
    <div class="startup-details">
      <div class="startup-progress" aria-hidden="true"><span></span></div>
      <div class="startup-status" role="status" aria-live="polite"><h1 class="startup-stage"></h1><p class="startup-message"></p></div>
      <div class="startup-controls"><div class="startup-actions" hidden><button class="startup-retry" type="button"></button><button class="startup-open secondary" type="button" hidden></button></div></div>
    </div><aside class="startup-game"></aside></section>`;
  const stage = surface.querySelector('.startup-stage');
  const message = surface.querySelector('.startup-message');
  const actions = surface.querySelector('.startup-actions');
  const retry = surface.querySelector('.startup-retry');
  const open = surface.querySelector('.startup-open');
  // Keep the arrow decorative so keyboard/screen-reader names stay identical
  // to the translated action, including in right-to-left layouts.
  const openLabel=document.createElement('span');
  const openArrow=document.createElement('span');
  openArrow.className='startup-open-arrow';openArrow.setAttribute('aria-hidden','true');openArrow.textContent='\u2192';
  open.append(openLabel,openArrow);
  const preferences = window.electron?.presentation;
  const game = window.OffGridGame?.mount(surface.querySelector('.startup-game'),{locale:preferences?.locale});
  if (game && window.electron?.getPresentation) {
    void window.electron.getPresentation().then(value=>game.restore(value?.startupMoves)).catch(()=>{});
  }
  let copy = {opening:'Opening your workspace',attention:'Startup needs attention',reconnecting:'Waiting for your workspace',retry:'Retry connection',startupOpeningBody:'Restoring your workspace and getting things ready.',startupPreparing:'Preparing your model',startupPreparingBody:'Getting your first reply ready. Loading from USB can take about a minute.',startupSlowBody:'Still preparing. Larger models and USB drives can take longer.',startupOpenPreparing:'Open workspace while preparing',startupOpen:'Open workspace',startupRetryModel:'Retry preparation',...preferences?.copy};
  let failed = '', slow = false, preparingModel = false, retryAction, openAction, watchdog, closing=false, exitTimer;
  const render = () => {
    surface.dataset.startupState = failed ? 'recovery' : 'loading';
    stage.textContent = failed ? copy.attention : preparingModel ? copy.startupPreparing : slow ? copy.reconnecting : copy.opening;
    message.textContent = failed || (slow ? copy.startupSlowBody : preparingModel ? copy.startupPreparingBody : copy.startupOpeningBody);
    message.hidden = !failed && preparingModel && window.electron?.runsFromUSB!==true;
    actions.hidden = !failed && !slow && !openAction;
    retry.hidden = !failed && (!slow || preparingModel);
    retry.textContent = preparingModel ? copy.startupRetryModel : copy.retry;
    open.hidden = !openAction;
    openLabel.textContent = failed ? copy.startupOpen : copy.startupOpenPreparing;
  };
  const watch = () => { clearTimeout(watchdog); watchdog = setTimeout(() => { slow = true; render(); },30000); };
  surface.dataset.theme = preferences?.effectiveTheme || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light');
  const startupColors={'surface-0':'bg','surface-1':'surface-1','surface-2':'surface-2','line-strong':'line-strong',accent:'accent',text:'text',muted:'muted',line:'line'};
  if (preferences) {
    root.lang = preferences.locale;
    root.dir = preferences.direction === 'rtl' ? 'rtl' : 'ltr';
    root.dataset.reduceMotion = String(preferences.appearance?.reduceMotion === true);
    for (const [token,name] of Object.entries(startupColors)) {
      const color = preferences.palette?.[token];
      if (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) surface.style.setProperty('--'+name,color);
    }
  }
  // The workspace owns its live palette. Inherit it as soon as it exists so
  // changes to Settings or system appearance cannot leave a stale splash.
  function followWorkspacePalette() {
    if (!root.dataset.palette) return;
    surface.dataset.theme=root.dataset.theme;
    if (surface.hasAttribute('data-live-palette')) return;
    surface.setAttribute('data-live-palette','');
    for (const name of Object.values(startupColors)) surface.style.removeProperty('--'+name);
  }
  const themeChanges=new MutationObserver(followWorkspacePalette);
  themeChanges.observe(root,{attributes:true,attributeFilter:['data-palette','data-theme']});
  followWorkspacePalette();
  render(); watch(); document.body.append(surface);
  window.OffGridStartupMotion?.attach(surface.querySelector('.startup-progress span'));
  retry.addEventListener('click',() => {
    if (!retryAction || !failed) { location.reload(); return; }
    failed = ''; slow = false; render(); watch();
    surface.querySelector('section').focus({preventScroll:true});
    retryAction();
  });
  open.addEventListener('click',()=>openAction?.());
  const dispose = () => { themeChanges.disconnect(); clearTimeout(watchdog); clearTimeout(exitTimer); game?.dispose(); window.removeEventListener('offgrid-workspace-startup',update); window.removeEventListener('pagehide',dispose); retryAction = undefined; openAction = undefined; };
  const reveal = () => {
    if(closing)return;
    closing=true;clearTimeout(watchdog);
    const restoreFocus=surface.contains(document.activeElement);
    delete root.dataset.workspaceBooting;
    surface.inert=true;
    if(app){app.removeAttribute('aria-hidden');app.inert=false;}
    if(restoreFocus)(app?.querySelector('.composer textarea:not(:disabled)')||app?.querySelector('input:not(:disabled),button:not(:disabled)'))?.focus({preventScroll:true});
    surface.setAttribute('aria-hidden','true');
    const finish=()=>{
      dispose();surface.remove();
    };
    if(root.dataset.reduceMotion==='true'||matchMedia('(prefers-reduced-motion:reduce)').matches){finish();return;}
    surface.dataset.startupState='leaving';
    surface.addEventListener('transitionend',event=>{if(event.target===surface&&event.propertyName==='opacity')finish();},{once:true});
    exitTimer=setTimeout(finish,220);
  };
  const update = event => {
    const state = event.detail;
    if (state?.ready) {
      reveal();return;
    }
    if(closing)return;
    if (state?.copy) copy = {...copy,...state.copy};
    if (state?.locale) {root.lang = state.locale;game?.setLocale(state.locale);}
    if (typeof state?.error === 'string') failed = state.error;
    if (state?.onRetry) retryAction = state.onRetry;
    if(typeof state?.preparingModel==='boolean'){
      if(state.preparingModel&&!preparingModel){slow=false;watch();}
      preparingModel=state.preparingModel;
    }
    openAction=typeof state?.onOpenWorkspace==='function'?state.onOpenWorkspace:undefined;
    render();
  };
  window.addEventListener('offgrid-workspace-startup',update);
  window.addEventListener('pagehide',dispose,{once:true});
})();
