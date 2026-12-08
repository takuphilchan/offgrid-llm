import { defineConfig } from 'vite';

import react from '@vitejs/plugin-react';
import computerCopy from './src/i18n/computer-experience.json' with { type: 'json' };
import desktopCopy from './src/i18n/desktop-presentation.json' with { type: 'json' };
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import compatibility from '../desktop/compatibility.cjs';
import { desktopCommandMessages } from './src/i18n/desktop-command';
import {buildPolicyPanel} from './policy-panel';
import { talkText } from './src/i18n/talk';
import { taskWorkspaceText } from './src/i18n/task-workspace';
import type {LocaleCode} from './src/i18n';

const startupAssets = ['startup-surface.css','action-colors.css','scrollbars.css','startup-welcome.js','startup-game.js','startup-motion.js','workspace-startup.js'];
export default defineConfig({
  base: '/ui/',
  // The package's browser export requires document at module initialization.
  // Its data-only decoder has identical entity semantics and also runs inside
  // the Markdown worker, where no DOM exists.
  resolve: { alias: { 'decode-named-character-reference': createRequire(import.meta.url).resolve('decode-named-character-reference') } },
  plugins: [react(), {name:'shared-startup-surface',
    configureServer(server) {
      server.middlewares.use((req,res,next)=>{
        const name=(req.url||'').split('?')[0].replace(/^\/ui\//,'/');
        if(name==='/desktop-presentation.json'){
          res.setHeader('Content-Type','application/json');
          res.end(JSON.stringify(desktopCopy));
          return;
        }
        if(!startupAssets.includes(name.slice(1)))return next();
        res.setHeader('Content-Type',name.endsWith('.css')?'text/css':'application/javascript');
        res.end(readFileSync(resolve(import.meta.dirname,'../desktop'+name)));
      });
    },
    generateBundle() {
      for(const name of startupAssets)this.emitFile({type:'asset',fileName:name,source:readFileSync(resolve(import.meta.dirname,'../desktop',name))});
    }
  }, {name:'shared-computer-copy', generateBundle() {
    this.emitFile({type:'asset',fileName:'desktop-policy-panel.html',source:buildPolicyPanel()});
    this.emitFile({type:'asset',fileName:'desktop-command.json',source:JSON.stringify(desktopCommandMessages)});
    const phases = Object.fromEntries((Object.keys(desktopCommandMessages) as LocaleCode[]).map(locale=>{
      const copy=talkText(locale);
      return [locale,{listening:copy.listening,working:copy.thinking,speaking:copy.speaking,transcribing:copy.transcribing,checking:copy.checking,permission:taskWorkspaceText(locale).needsAccess}];
    }));
    this.emitFile({type:'asset',fileName:'desktop-talk.json',source:JSON.stringify(phases)});
    this.emitFile({type:'asset',fileName:'desktop-presentation.json',source:JSON.stringify(desktopCopy)});
    this.emitFile({type:'asset',fileName:'theme-NOTICE.txt',source:readFileSync(resolve(import.meta.dirname,'../desktop/theme-NOTICE.txt'),'utf8')});
    this.emitFile({type:'asset',fileName:'computer-experience.json',source:JSON.stringify(computerCopy)});
  }}, {name:'desktop-compatibility', writeBundle(options) {
    const root = resolve(options.dir!);
    writeFileSync(resolve(root, 'desktop-compatibility.json'), JSON.stringify(compatibility.createManifest(readFileSync(resolve(root, 'index.html')))) + '\n');
    compatibility.verifyUI(root);
  }}],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    target: 'es2022'
  },
  server: {
    port: 5173,
    // Playwright writes and removes locked traces on Windows. These generated
    // artifacts are never application modules and must not restart the server.
    watch: { ignored: ['**/test-results*/**', '**/playwright-report/**'] },
    proxy: process.env.OFFGRID_FIXTURE_TEST === '1' ? undefined : {
      '/api': 'http://127.0.0.1:11611',
      '/v1': 'http://127.0.0.1:11611',
      '/health': 'http://127.0.0.1:11611',
      '/mcp': 'http://127.0.0.1:11611'
    }
  }
});
