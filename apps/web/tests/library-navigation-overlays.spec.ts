import {expect, test} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
import {craftFixture} from './helpers/craft-fixture';
import {workflow} from '../src/i18n/workflow';
import {workspaceManagement} from '../src/i18n/workspace-management';
import palettes from '../../desktop/theme-palettes.json' with {type:'json'};

const documents = [
  {id:'markets', name:'Market survey.txt', size:4192, source_retained:true, index_status:'ready', chunk_count:2},
  {id:'visits', name:'Field visits.csv', size:9260, source_retained:true, index_status:'ready', chunk_count:4},
];

for (const [locale, theme, width] of [['en','light',1280],['ar','dark',360]] as const) {
  test('read a Library document and continue with that source on ' + locale, async ({page}, info) => {
    const state = await craftFixture(page,locale,theme);
    await page.setViewportSize({width,height:800});
    await page.route('**/api/v2/system', r => r.fulfill({json:{workspace_id:'craft', api_version:2,
      capabilities:['scoped-knowledge-chat-v1','document-comparison-jobs-v1','document-analysis-history-v1','document-synthesis-candidates-v1']}}));
    await page.route('**/v1/documents', r => r.fulfill({json:{documents}}));
    await page.route('**/v1/documents/source?**', r => r.fulfill({json:{document:documents[0],
      content:'Market survey\n\nInterviews took place on Tuesday and Thursday.\n\nEach team recorded the market, date and language of the interview.'}}));
    await page.goto('/ui/#/chat');
    await page.locator('.composer textarea').fill('What did the interviews cover?');
    await page.evaluate(() => {location.hash='#/knowledge';});
    const list = page.locator('.knowledge-documents');
    const file = list.getByRole('article',{name:documents[0].name});
    await expect(file).toBeVisible();
    const tools = page.locator('.knowledge-workflows');
    expect((await tools.boundingBox())!.y).toBeGreaterThanOrEqual((await list.boundingBox())!.y + (await list.boundingBox())!.height);
    await page.screenshot({path:info.outputPath('library.png')});
    await file.getByText(documents[0].name,{exact:true}).click();
    const reader = page.locator('dialog:modal');
    await expect(reader.locator('pre')).toContainText('Tuesday and Thursday');
    await expect(reader.getByRole('button',{name:workspaceManagement(locale).askKnowledge})).toBeInViewport();
    await page.screenshot({path:info.outputPath('source.png')});
    await page.keyboard.press('Escape');
    await expect(file.getByRole('button',{name:documents[0].name,exact:true})).toBeFocused();
    await page.keyboard.press('Enter');
    await reader.getByRole('button',{name:workspaceManagement(locale).askKnowledge}).click();
    await expect(page.locator('.composer-source-scope')).toContainText(documents[0].name);
    await expect(page.locator('.composer-source-scope')).not.toContainText(documents[1].name);
    await expect(page.locator('.composer textarea')).toHaveValue('What did the interviews cover?');
    expect(state.writes).toEqual([]);
  });
}

test('revoking a Library document closes the already open source', async ({page}) => {
  await craftFixture(page,'en','light');
  let accessible=true;
  await page.route('**/v1/documents', r => r.fulfill({json:{documents:accessible?documents:[]}}));
  await page.route('**/v1/documents/source?**', r => r.fulfill({json:{document:documents[0],content:'An access-scoped note'}}));
  await page.goto('/ui/#/knowledge');
  await page.getByRole('button',{name:'View source'}).first().click();
  await expect(page.getByRole('dialog')).toContainText('An access-scoped note');
  accessible=false;
  await page.evaluate(async () => {
    const pending:Promise<unknown>[]=[];
    window.dispatchEvent(new CustomEvent('offgrid:refresh-workspace',{detail:pending}));
    await Promise.all(pending);
  });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText(documents[0].name,{exact:true})).toHaveCount(0);
});

test('Escape dismisses search, expanded view and source in order',async ({page})=>{
  const state=await craftFixture(page,'en','light');
  const source={...documents[0],original_retained:true,extraction_revision:'r1'};
  await page.route('**/v1/documents',r=>r.fulfill({json:{documents:[source]}}));
  await page.route('**/v1/documents/source?**',r=>r.fulfill({json:new URL(r.request().url()).searchParams.get('format')==='preview'
    ? {sha256:'a'.repeat(64),format:'txt',units:[{kind:'section',index:1,state:'ready',text:'A field note'}]}
    : {document:source,content:'A field note'}}));
  await page.goto('/ui/#/knowledge');
  const open=page.getByRole('button',{name:'View source',exact:true});await open.click();
  const reader=page.locator('dialog:modal .document-reader');
  await expect(reader.locator('.document-reader-surface pre')).toHaveText('A field note');
  await reader.locator('.document-expand').click();
  await page.keyboard.press('Control+f');
  const search=reader.getByRole('searchbox');await expect(search).toBeFocused();await search.fill('field');
  await search.press('Escape');await expect(search).toHaveCount(0);await expect(reader).toHaveAttribute('data-expanded','true');
  await page.keyboard.press('Escape');await expect(reader).toHaveAttribute('data-expanded','false');
  await page.keyboard.press('Escape');await expect(open).toBeFocused();expect(state.writes).toEqual([]);
});

for (const [width, locale] of [[1440,'en'],[768,'en'],[360,'ar']] as const) {
  test('page actions and content use the same gutters at '+width,async ({page},info) => {
    await craftFixture(page,locale,locale==='ar'?'dark':'light');
    await page.setViewportSize({width,height:800});
    for (const route of ['knowledge','models','activity','agents/profiles']) {
      await page.goto('/ui/#/'+route);
      await expect(page.locator('main .page-content h2').first()).toBeVisible();
      const gutter = (selector:string) => page.locator(selector).evaluate(el=>{
        const rect=el.getBoundingClientRect(), style=getComputedStyle(el);
        return [rect.left+parseFloat(style.paddingLeft),rect.right-parseFloat(style.paddingRight)];
      });
      expect(await gutter('main > .topbar')).toEqual(await gutter('main > .page-content'));
      if(route!=='knowledge') continue;
      const header=page.locator('.knowledge-workspace > header');
      const actions=header.locator('.action-group');
      await expect(actions.locator('.library-ask-action')).toBeVisible();
      const boxes=await actions.locator('button:visible').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().toJSON()));
      expect(boxes).toHaveLength(3);
      for(const box of boxes){
        expect(Math.abs(box.y+box.height/2-boxes[0].y-boxes[0].height/2)).toBeLessThanOrEqual(1);
        expect(box.x).toBeGreaterThanOrEqual(0);expect(box.right).toBeLessThanOrEqual(width);
      }
      expect(Math.abs(boxes[0].height-boxes[1].height)).toBeLessThanOrEqual(1);
      await page.screenshot({path:info.outputPath('aligned-library.png')});
    }
  });
}

test('palette, confirmation, utility and theme share the same popup surface',async ({page},info) => {
  await craftFixture(page,'en','dark');
  await page.setViewportSize({width:760,height:640});
  await page.goto('/ui/#/knowledge');
  const more=page.locator('.knowledge-documents .utility-popover > button').first();
  await more.click();
  const menu=page.locator('[popover]:popover-open');
  const surface=async (selector:string)=>page.locator(selector).evaluate(el=>{
    const style=getComputedStyle(el);
    return [style.backgroundColor,style.borderTopColor,style.borderRadius,style.boxShadow];
  });
  const expected=await surface('[popover]:popover-open');
  await menu.getByRole('button',{name:'Delete',exact:true}).click();
  await expect(page.locator('dialog:modal')).toBeVisible();
  expect(await surface('dialog:modal')).toEqual(expected);
  await page.screenshot({path:info.outputPath('confirmation.png')});
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await page.keyboard.press('Control+k');
  await expect(page.locator('dialog:modal input')).toBeFocused();
  expect(await surface('dialog:modal')).toEqual(expected);
  await page.keyboard.press('Escape');
  await page.evaluate(()=>{location.hash='#/settings/appearance';});
  await page.locator('.theme-summary').first().click();
  await expect(page.locator('.theme-chooser:modal')).toBeVisible();
  expect(await surface('dialog:modal')).toEqual(expected);
  await page.keyboard.press('Escape');
  await expect(page.locator('.theme-summary').first()).toBeFocused();
});

test('sidebar toggle retains focus and a collapsed rail keeps New chat in place',async ({page})=>{
  await craftFixture(page,'en','light');
  await page.goto('/ui/#/chat');
  await expect(page.locator('.composer textarea')).toBeEnabled();
  await expect(page.locator('#workspace-startup')).toHaveCount(0);
  const toggle=page.locator('.sidebar-collapse');
  await toggle.focus(); await expect(toggle).toBeFocused(); await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  await expect(toggle).toBeFocused();
  const newChat=page.locator('.sidebar-create .new-chat-button');
  const before=await newChat.boundingBox();
  await page.locator('.sidebar a[href="#/knowledge"]').click();
  await expect(page.locator('.knowledge-documents')).toBeVisible();
  const after=await newChat.boundingBox();
  expect(after!.y).toBeCloseTo(before!.y,0);
  await page.locator('.sidebar a[href="#/settings"]').click();
  await toggle.focus();await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded','true');await expect(toggle).toBeFocused();
});

test('rendered action labels retain contrast across shipped palettes',async ({page},info)=>{
  await craftFixture(page,'en','light');
  await page.goto('/ui/#/knowledge');
  await page.route('**/v1/documents',r=>r.fulfill({json:{documents}}));
  await page.reload();
  const add=page.getByRole('button',{name:'Add document',exact:true});
  await expect(add).toBeEnabled();
  const ask=page.getByRole('button',{name:'Ask using Knowledge',exact:true});
  const ratios:number[]=[];
  async function check(control:typeof add,description:string) {
    const ratio=await control.evaluate(el=>{
      const style=getComputedStyle(el),ctx=document.createElement('canvas').getContext('2d')!;
      function luminance(color:string){
        ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);
        const [r,g,b,alpha]=ctx.getImageData(0,0,1,1).data;
        if(alpha!==255)throw Error('Expected a solid action fill: '+color);
        const linear=[r,g,b].map(c=>c/255).map(c=>c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4);
        return linear[0]*0.2126+linear[1]*0.7152+linear[2]*0.0722;
      }
      const a=luminance(style.color),b=luminance(style.backgroundColor);
      return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
    });
    expect(ratio,description).toBeGreaterThanOrEqual(4.5);ratios.push(ratio);
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  for(const [name,modes] of Object.entries(palettes.themes))for(const [mode,tokens] of Object.entries(modes)){
    await page.evaluate(({mode,tokens})=>{
      document.documentElement.dataset.theme=mode;
      for(const [key,value] of Object.entries(tokens))document.documentElement.style.setProperty('--'+key,value);
    },{mode,tokens});
    await page.locator('.knowledge-workspace > header h2').click();
    await page.mouse.move(1,1);
    await check(add,name+' '+mode+' primary');await check(ask,name+' '+mode+' secondary');
    if(name==='offgrid')await page.screenshot({path:info.outputPath('library-'+mode+'.png')});
    await add.hover();await check(add,name+' primary hover');await ask.hover();await check(ask,name+' secondary hover');
    await page.locator('.knowledge-documents .utility-popover > button').first().click();
    await page.locator(':popover-open').getByRole('button',{name:'Delete',exact:true}).click();
    const danger=page.locator('dialog:modal .danger-button');
    await page.mouse.move(1,1);await check(danger,name+' destructive');await danger.hover();await check(danger,name+' destructive hover');
    await page.keyboard.press('Escape');
  }
  const report=info.outputPath('contrast.json');
  await writeFile(report,JSON.stringify({samples:ratios.length,minimum:Math.min(...ratios)}));
  await info.attach('contrast',{path:report,contentType:'application/json'});
});

for(const [mode,palette] of [['light','solarized'],['dark','dracula']] as const){
  test('Chat Send uses the same primary colors as Add document in '+mode,async({page})=>{
    await craftFixture(page,'en',mode);
    await page.addInitScript(({mode,palette})=>{
      localStorage.setItem('offgrid.appearance.v1',JSON.stringify({version:1,light:'offgrid',dark:'offgrid',[mode]:palette,textSize:100,reduceMotion:true}));
    },{mode,palette});
    await page.goto('/ui/#/knowledge');
    await expect(page.locator('.knowledge-heading-import .library-create-action')).toBeEnabled();
    const colors=async(selector:string)=>page.locator(selector).evaluate(el=>{
      const style=getComputedStyle(el);
      return [style.color,style.backgroundColor];
    });
    const primary=await colors('.library-create-action');
    await page.locator('.sidebar a[href="#/chat"]').click();
    await page.locator('.composer textarea').fill('Unsent local draft');
    await expect(page.locator('.composer-submit')).toBeEnabled();
    expect(await colors('.composer-submit')).toEqual(primary);
  });
}
