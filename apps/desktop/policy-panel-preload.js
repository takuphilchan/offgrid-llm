'use strict';
const {ipcRenderer}=require('electron');
window.addEventListener('DOMContentLoaded',()=>{
  const panel=document.querySelector('main');
  ipcRenderer.once('policy-panel-init',(_event,{locale,direction,palette,selected,maxHeight})=>{
    const template=[...document.querySelectorAll('template')].find(item=>item.lang===locale)||document.querySelector('template[lang="en"]');
    document.documentElement.lang=template.lang;
    document.documentElement.dir=direction==='rtl'?'rtl':'ltr';
    for(const key of ['surface-1','surface-2','text','muted','line','accent']){
      if(/^#[\da-f]{6}$/i.test(palette?.[key]))document.documentElement.style.setProperty('--'+key,palette[key]);
    }
    panel.append(template.content.cloneNode(true));
    panel.style.maxHeight=maxHeight+'px';
    for(const input of panel.querySelectorAll('input[type=radio]'))input.checked=input.value===selected;
    const choose=choice=>ipcRenderer.send('policy-panel-choice',choice);
    panel.addEventListener('click',event=>{
      if(!event.isTrusted)return;
      if(event.target.closest('[data-policy-settings]'))choose('settings');
      // Pointer activation of a label generates an additional trusted click
      // on the radio. Only that radio click counts as the owner's decision.
      else if(event.target.matches('input[type=radio]'))choose(event.target.value);
    });
    panel.addEventListener('keydown',event=>{
      if(!event.isTrusted)return;
      if(event.key==='Escape'){event.preventDefault();choose('dismissed');}
      if(event.key==='Enter'&&event.target.matches('input[type=radio]')){
        event.preventDefault();choose(event.target.value);
      }
      // Arrow navigation inspects choices without granting one.
      if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(event.key)){
        const rows=[...panel.querySelectorAll('input[type=radio],button')];
        const index=rows.indexOf(document.activeElement);
        const next=event.key==='Home'?0:event.key==='End'?rows.length-1:
          (index+(event.key==='ArrowUp'||event.key==='ArrowLeft'?-1:1)+rows.length)%rows.length;
        event.preventDefault();rows[next].focus();
      }
    });
    panel.focus({preventScroll:true});
    const resize=()=>ipcRenderer.send('policy-panel-size',panel.getBoundingClientRect().height);
    new ResizeObserver(resize).observe(panel);
    resize();
  });
  ipcRenderer.send('policy-panel-ready');
});
