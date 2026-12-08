import type {Page} from '@playwright/test';

// Playwright request routing can stall real stylesheet requests from an
// about:blank child. Stub only the service fetches used by the composer so
// both windows load the production CSS and fonts through Chromium itself.
export async function compactMenuService(page: Page, locale: string) {
  const writes: string[] = [];
  await page.exposeFunction('recordCompactMenuWrite', (path: string) => { writes.push(path); });
  await page.addInitScript(({locale}) => {
    localStorage.setItem('offgrid.onboarding.complete', 'true');
    localStorage.setItem('offgrid.locale', locale);
    localStorage.setItem('offgrid.theme', 'dark');
    const model = 'Workshop-Model-1';
    const responses: Record<string,unknown> = {
      '/health': {status:'healthy'},
      '/v1/users/me': {authenticated:false,auth_required:false},
      '/v1/system/config': {version:'fixture',require_auth:false},
      '/api/v2/system': {product:'offgrid',workspace_id:'craft',capabilities:[
        'agent-conversations-v1','agent-profiles-v1','session-files-v1','session-images-v1',
        'conversation-input-admission-v1','conversation-inputs-v1','conversation-computer-policy-v1'
      ]},
      '/v1/models': {data:Array.from({length:9},(_,i)=>({id:`Workshop-Model-${i+1}`,type:'chat'}))},
      '/api/v2/models': {models:[]},
      '/api/v2/models/operations': {operations:[]},
      '/api/v2/agent-profiles': {profiles:[{id:'researcher',actor:'local',workspace:'craft',revision:3,
        digest:'fixture',settings:{name:'Researcher',model,instructions:'Read approved sources.'}}]},
      '/v1/sessions': {sessions:[]},
      '/v1/agents/tasks': [],
      '/api/v2/jobs': [],
      '/api/v2/computer/status': {available:false}
    };
    const fetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), document.baseURI);
      if (url.origin !== location.origin || !(url.pathname === '/health' || /^\/(?:v1|api\/v2)\//.test(url.pathname))) {
        return fetch(input, init);
      }
      if ((init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase() !== 'GET') {
        await (window as unknown as {recordCompactMenuWrite(path: string): Promise<void>}).recordCompactMenuWrite(url.pathname);
      }
      return Response.json(responses[url.pathname] ?? {});
    };
  }, {locale});
  return {writes};
}
