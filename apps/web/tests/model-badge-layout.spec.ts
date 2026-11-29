import {test,expect} from '@playwright/test';
import {craftFixture} from './helpers/craft-fixture';
import {mkdirSync} from 'node:fs';

for (const locale of ['en','ar']) for (const width of [1280,390]) test(`recommended badge stays beside its title: ${locale} ${width}`,async({page})=>{
 await craftFixture(page,locale,'light');
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.setViewportSize({width,height:900});
 await page.route('**/v1/catalog',route=>route.fulfill({json:{models:[{id:'Qwen3.5-2B-Q4_K_M',name:'Qwen 3.5 2B',description:'Local multilingual conversation model.',type:'llm',recommended:true,size_bytes:1280835840,min_ram_gb:4,parameters:'2B',quant:'Q4_K_M',repo:'fixture/model',file:'model.gguf',license:'Apache-2.0'}]}}));
 await page.goto('/ui/#/models');await page.locator('#model-view-discover').click();
 const title=page.locator('.catalog-card .model-identity-heading h3'),badge=page.locator('.catalog-card .model-recommended');
 await expect(title).toBeVisible();await expect(badge).toBeVisible();
 for(const zoom of [1,1.25]){
  await page.evaluate(value=>{document.documentElement.style.fontSize=`${16*value}px`;},zoom);
  const frames=await title.evaluate(async heading=>{
    const badge=heading.parentElement!.querySelector('.model-recommended')!;
    const frames=[];
    for(let i=0;i<3;i++){
      await new Promise(requestAnimationFrame);
      const a=heading.getBoundingClientRect(), b=badge.getBoundingClientRect();
      frames.push({top:Math.abs(a.y-b.y), gap:document.dir==='rtl'||getComputedStyle(heading).direction==='rtl'?a.left-b.right:b.left-a.right});
    }
    return frames;
  });
  for(const frame of frames){expect(frame.top).toBeLessThan(8);expect(frame.gap).toBeGreaterThanOrEqual(4);}
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 }
 mkdirSync('../../build/ui-craft/surface-audit',{recursive:true});
 await page.screenshot({path:`../../build/ui-craft/surface-audit/models-${locale}-${width}.png`,fullPage:true});
});
