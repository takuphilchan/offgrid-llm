import {createElement,Fragment} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {ApprovalChoices,ApprovalSettings} from './src/features/agents/ApprovalChoices';
import {locales} from './src/i18n';
import {dictionaryLocale,languageRegistry,type LanguageCode} from './src/i18n/language';
import packs from './src/i18n/language-packs.json' with {type:'json'};
import sessionHelp from './src/i18n/desktop-policy-session.json' with {type:'json'};

// Inline the same typefaces as the workspace. This local-only document has a
// closed CSP and does not need file or network privileges to load its fonts.
function localFonts(stylesheet:string) {
  const file=resolve(import.meta.dirname,'node_modules',stylesheet);
  return readFileSync(file,'utf8').replace(/url\(\.\/files\/([^)]*)\)/g,(_match,name:string)=>{
    const bytes=readFileSync(resolve(file,'../files',name));
    const mime=name.endsWith('.woff2')?'font/woff2':'font/woff';
    return 'url(data:'+mime+';base64,'+bytes.toString('base64')+')';
  });
}

// The installed desktop owns this document and its isolated preload. Both the
// host and the workspace use the same component and CSS for every policy.
export function buildPolicyPanel() {
  const templates=Object.keys(languageRegistry).map(tag=>{
    const locale=tag as LanguageCode;
    const pack=packs[locale as keyof typeof packs];
    const settings=pack?.messages.nav?.settings ?? locales[dictionaryLocale(locale)].messages.nav.settings;
    const fullHelp=sessionHelp[locale.toLowerCase() as keyof typeof sessionHelp];
    const content=renderToStaticMarkup(createElement(Fragment,null,
      createElement(ApprovalChoices,{id:'policy',locale,fullHelp}),
      createElement(ApprovalSettings,{label:settings})));
    return '<template lang="'+locale+'">'+content+'</template>';
  });
  const css=readFileSync(resolve(import.meta.dirname,'src/features/agents/approval-choices.css'),'utf8');
  const fonts=[localFonts('@fontsource-variable/ibm-plex-sans/wght.css'),...[400,500,600].map(weight=>localFonts('@fontsource/ibm-plex-sans-arabic/arabic-'+weight+'.css'))].join('\n');
  return '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; font-src data:; style-src \'unsafe-inline\'"><title>OffGrid</title><style>'+fonts+
    ':root{font-family:"Segoe UI Variable","Segoe UI",system-ui,"IBM Plex Sans Variable","IBM Plex Sans Arabic",sans-serif;--type-ui:14px;--type-meta:13px;--surface-1:#fff;--surface-2:#efefed;--text:#171717;--muted:#535351;--line:#e2e2e0;--accent:#976300}'+
    ':root:is([lang=ar],[lang=fa],[lang=ur]){font-family:"IBM Plex Sans Arabic","IBM Plex Sans Variable",sans-serif}'+
    '*{box-sizing:border-box}body{margin:0;background:transparent;color:var(--text)}button{font:inherit;line-height:1.4;cursor:pointer}'+
    'main{overflow:auto;overscroll-behavior:contain;background:var(--surface-1);border:1px solid var(--line);outline:none}'+css+
    '</style></head><body><main class="task-access-policy access-mode-panel" tabindex="-1"></main>'+templates.join('')+'</body></html>';
}
