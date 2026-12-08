import { useLayoutEffect, useRef, useState } from 'react';
import {transitionPresentation} from '../../lib/presentation-transition';
import {useWorkspaceBehavior} from '../../lib/workspace-behavior';

// A searchable picker has its own scrollable list. Include the rows hidden
// inside that list when deciding how much room to ask the desktop for.
function menuHeight(panel: HTMLElement) {
  const list = panel.querySelector<HTMLElement>(':scope > .utility-popover-content > [role=listbox]');
  const extra = list ? list.scrollHeight - list.clientHeight : 0;
  const border = panel.offsetHeight - panel.clientHeight;
  return Math.min(list ? 360 : 640, Math.max(1, panel.scrollHeight + extra + border));
}

/** Expand compact text mode for an open menu without changing its work state. */
export function useCommandWindowLayout(layout: 'input' | 'work' | 'voice') {
  const [expanded]=useWorkspaceBehavior('expanded-quick-window');
  const [voiceVisible, setVoiceVisible] = useState(layout === 'voice');
  const previous = useRef<string | undefined>(undefined);
  const clippedInputWidth = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    let mounted = true;
    let frame = 0;
    let generation = 0;
    let possibleClipWidth: number | undefined;
    let shell: HTMLElement | null = null;
    let observedPanels: HTMLElement[] = [];
    const clearPlacement = () => {
      if (!shell) return;
      delete shell.dataset.menuEdge;
      shell.style.removeProperty('--command-menu-reserve');
    };
    const fit = () => {
      const compact = document.querySelector<HTMLElement>('.command-window');
      if (shell && shell !== compact) clearPlacement();
      shell = compact;
      const composer = compact?.querySelector<HTMLElement>('.composer');
      const panels = Array.from(composer?.querySelectorAll<HTMLElement>('.utility-popover-panel:popover-open') ?? []);
      if (panels.length !== observedPanels.length || panels.some((p,i) => p !== observedPanels[i])) {
        menuObserver.disconnect();
        menuChanges.disconnect();
        for (const panel of panels) {
          if (panel.firstElementChild) menuObserver.observe(panel.firstElementChild);
          menuChanges.observe(panel, {childList:true,subtree:true,characterData:true});
        }
        observedPanels = panels;
      }
      if (clippedInputWidth.current !== undefined && innerWidth > clippedInputWidth.current + 1) clippedInputWidth.current = undefined;
      const settled = !document.documentElement.hasAttribute('data-window-transition');
      // The host caption and React's compact workspace update independently.
      // Both the origin and the bottom must have reached the compact viewport.
      const workspace = compact?.querySelector('.workspace')?.getBoundingClientRect();
      const viewportReady = workspace && Math.abs(workspace.top) < 2 && Math.abs(workspace.bottom - innerHeight) < 2;
      const caption = document.getElementById('offgrid-native-chrome');
      let clipped = false;
      if (settled && viewportReady && !caption?.getClientRects().length && layout === 'input' && compact && composer?.getClientRects().length) {
        const headerBottom=compact.querySelector('.command-window-header')?.getBoundingClientRect().bottom ?? 0;
        const editor=composer.getBoundingClientRect();
        clipped = headerBottom+composer.scrollHeight>innerHeight+1 || editor.top+composer.scrollHeight>innerHeight+1;
      }
      // A single resize sample can still contain the previous composer's
      // measurements. Confirm clipping on the next frame before retaining it.
      if (clipped && possibleClipWidth === innerWidth) clippedInputWidth.current = innerWidth;
      else if (clipped) scheduleFit();
      possibleClipWidth = clipped ? innerWidth : undefined;
      // Zoom can leave the native input window shorter than its controls. Use
      // the existing work size and retain it at this width, so its resize does
      // not immediately shrink the window again. Widening permits input size.
      // A menu can already be using work height when zoom changes. Keep that
      // height before its closing callback can request a now-too-short input
      // size. Native window bounds can update before the renderer viewport
      // during animation, so read Chromium's actual zoom when available.
      const zoom = window.electron?.getCommandZoomFactor?.() ?? window.outerWidth / innerWidth;
      const zoomNeedsRoom = zoom > 1.2;
      const needsRoom = compact && (expanded || clippedInputWidth.current !== undefined || zoomNeedsRoom);
      const detached = window.electron?.commandPopupProtocol === 1;
      const fitMenu = compact && !detached && !needsRoom && layout === 'input' && window.electron?.commandMenuLayoutProtocol === 1 && window.electron.setCommandLayout;
      const height = fitMenu && panels.length ? Math.max(...panels.map(menuHeight)) : 0;
      const effective = layout === 'input' && (needsRoom || !detached && !height && document.querySelector(':popover-open')) ? 'work' : layout;
      const key = height ? `menu:${height}` : effective;
      if (key === previous.current) return;
      const initial = previous.current === undefined;
      const voiceChanged = (effective === 'voice') !== (previous.current === 'voice');
      previous.current = key;
      const request = ++generation;
      if (!height) clearPlacement();
      const apply = async (reduceMotion: boolean) => {
        if (!mounted) return;
        setVoiceVisible(effective === 'voice');
        const bridge = window.electron;
        const motion = {prepared:true, reduceMotion};
        const result = await bridge?.setCommandLayout?.(effective, motion, height ? {height} : undefined).catch(reason => {
          if (!height || !mounted || request !== generation) throw reason;
          clearPlacement();
          return bridge?.setCommandLayout?.('work', motion);
        });
        if (!mounted || request !== generation || !compact || !height) return;
        const placement = result?.menuPlacement;
        if (placement && placement.reserve > 0) {
          compact.style.setProperty('--command-menu-reserve', `${placement.reserve}px`);
          compact.dataset.menuEdge = placement.edge;
        } else clearPlacement();
      };
      // Only voice swaps and compact native resizing change the surface. A
      // normal menu or longer draft must not fade a browser/full workspace.
      if (initial || !voiceChanged) void apply(true).catch(() => {});
      else void transitionPresentation(apply).catch(() => {});
    };
    const scheduleFit = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(fit); };
    const menuObserver = new ResizeObserver(scheduleFit);
    const menuChanges = new MutationObserver(scheduleFit);
    fit();
    const observer = new ResizeObserver(scheduleFit);
    document.querySelectorAll('.composer, .composer textarea, .command-window-header, .command-window .workspace').forEach(node => observer.observe(node));
    const transition = new MutationObserver(scheduleFit);
    transition.observe(document.documentElement, { attributes: true, attributeFilter: ['data-window-transition','data-compact-chrome'] });
    document.addEventListener('toggle', scheduleFit, true);
    window.addEventListener('resize', scheduleFit);
    return () => {
      mounted = false; clearPlacement();
      if (previous.current?.startsWith('menu:')) previous.current = undefined;
      cancelAnimationFrame(frame); observer.disconnect(); menuObserver.disconnect(); menuChanges.disconnect(); transition.disconnect();
      document.removeEventListener('toggle', scheduleFit, true); window.removeEventListener('resize', scheduleFit);
    };
  }, [layout, expanded]);
  return voiceVisible;
}
