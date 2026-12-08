import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';

const appearanceAttributes = ['lang','dir','data-theme','data-palette','data-reduce-motion','style'];

function copyStyles(doc: Document) {
  const resources: Promise<void>[] = [];
  for (const original of document.head.querySelectorAll('style,link[rel="stylesheet"]')) {
    // This stylesheet paints the boot screen before React mounts. A menu
    // has no boot screen and should never wait for this separate resource.
    if (original instanceof HTMLLinkElement && new URL(original.href).pathname.endsWith('/startup-surface.css')) continue;
    const copy = doc.importNode(original, true);
    if (original instanceof HTMLLinkElement) {
      const link = copy as HTMLLinkElement;
      link.href = original.href;
      resources.push(new Promise<void>((resolve, reject) => {
        link.onload = () => resolve();
        link.onerror = () => reject(new Error('command_popup_stylesheet_unavailable'));
      }));
    }
    doc.head.append(copy);
  }
  return Promise.all(resources);
}

/** The popup hosts the same React subtree as the composer. Keep its portal
 * container stable while moving it between documents so file and settings
 * state, pending requests and selection handlers survive native dismissal. */
export function useCommandPopup(
  enabled: boolean, button: RefObject<HTMLButtonElement | null>, panel: RefObject<HTMLDivElement | null>,
  align: 'start' | 'end', width: number, height: number, className: string,
) {
  const supported = enabled && window.electron?.commandPopupProtocol === 1;
  const [container] = useState(() => document.createElement('div'));
  const session = useRef<{name:string; view:Window; cleanup:()=>void} | null>(null);
  const sequence = useRef(0);
  const pending = useRef(false);

  const dismiss = useCallback((focus = false) => {
    sequence.current++;
    pending.current = false;
    const current = session.current;
    session.current = null;
    if (!current) return;
    current.cleanup();
    if (panel.current?.matches(':popover-open')) panel.current.hidePopover();
    button.current?.parentElement?.append(container);
    void window.electron?.dismissCommandPopup?.(current.name).catch(() => {});
    if (focus) button.current?.focus({preventScroll:true});
  }, [button, panel, container]);

  useLayoutEffect(() => {
    if (!supported) return;
    container.className = 'command-popup-mount';
    button.current?.parentElement?.append(container);
    const bridge = window.electron;
    const remove = bridge?.onCommandPopupClosed?.(name => {
      if (session.current?.name === name) dismiss();
    });
    const leave = () => dismiss();
    const mode = bridge?.onCommandWindow?.(state => { if (state.mode !== 'compact') dismiss(); });
    window.addEventListener('hashchange', leave);
    return () => {
      remove?.(); mode?.(); window.removeEventListener('hashchange', leave);
      dismiss(); container.remove();
    };
  }, [supported, button, container, dismiss]);

  const available = () => supported && !!button.current?.closest('.command-window .composer');
  const show = async () => {
    if (!available() || pending.current || session.current || !button.current || !panel.current) return;
    const bridge = window.electron;
    if (!bridge?.prepareCommandPopup || !bridge.updateCommandPopup || !bridge.dismissCommandPopup) return;
    const request = ++sequence.current;
    pending.current = true;
    const trigger = button.current, card = panel.current;
    const anchor = trigger.getBoundingClientRect();
    let name: string | undefined;
    try {
      ({name} = await bridge.prepareCommandPopup({x:anchor.x, y:anchor.y, width:anchor.width, height:anchor.height,
        align, rtl:getComputedStyle(trigger).direction === 'rtl', panelWidth:width, panelHeight:height}));
      if (request !== sequence.current || !trigger.isConnected || !available()) {
        await bridge.dismissCommandPopup(name); return;
      }
      const view = window.open('about:blank', name);
      if (!view) throw new Error('command_popup_unavailable');
      view.opener = null;
      const doc = view.document;
      doc.documentElement.dataset.commandPopup = '';
      doc.title = trigger.getAttribute('aria-label') ?? '';
      const base = doc.createElement('base'); base.href = document.baseURI; doc.head.append(base);
      const synchronize = () => {
        const source = document.documentElement;
        for (const attr of appearanceAttributes) {
          const value = source.getAttribute(attr);
          if (value === null) doc.documentElement.removeAttribute(attr);
          else doc.documentElement.setAttribute(attr, value);
        }
      };
      synchronize();
      const styles = copyStyles(doc);
      const theme = new MutationObserver(synchronize);
      theme.observe(document.documentElement, {attributes:true,attributeFilter:appearanceAttributes});
      const popupName = name;
      let lastHeight = 0, frame = 0, stylesTimer: number | undefined;
      const fit = () => {
        if (!card.matches(':popover-open') || !session.current || session.current.name !== popupName) return;
        const layers = [card,...card.querySelectorAll<HTMLElement>('.utility-popover-panel:popover-open')];
        const active = layers[layers.length - 1];
        const list = active.querySelector<HTMLElement>(':scope > .utility-popover-content > [role=listbox]');
        const natural = active.scrollHeight + active.offsetHeight - active.clientHeight + (list ? list.scrollHeight - list.clientHeight : 0);
        const size = {width, height:Math.min(list ? 360 : 640, Math.max(1, Math.ceil(natural)))};
        if (lastHeight === size.height) return;
        lastHeight = size.height;
        void bridge.updateCommandPopup!(popupName, size).catch(() => { if (session.current?.name === popupName) dismiss(); });
      };
      const schedule = () => { if (!frame) frame = view.requestAnimationFrame(() => { frame = 0; fit(); }); };
      const observer = new ResizeObserver(schedule);
      const changes = new MutationObserver(schedule);
      const leave = () => { if (session.current?.name === popupName) dismiss(); };
      const ownerDialog = (event:Event) => {
        if ((event.target as Element)?.matches?.('dialog:modal')) leave();
      };
      const outside = (event:PointerEvent) => {
        if (!trigger.contains(event.target as Node)) leave();
      };
      const ownerFocus = (event:FocusEvent) => {
        if (!trigger.contains(event.target as Node)) queueMicrotask(leave);
      };
      const ownerEscape = (event:KeyboardEvent) => {
        if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented || document.querySelector('dialog:modal')) return;
        event.preventDefault();
        dismiss(true);
      };
      const toggle = (event:Event) => {
        if (event.target === card && !card.matches(':popover-open')) dismiss();
        else schedule();
      };
      const navigate = (event:MouseEvent) => {
        const link = (event.target as Element | null)?.closest?.('a[href]');
        const href = link?.getAttribute('href');
        if (href?.startsWith('#/') && !event.defaultPrevented) {
          event.preventDefault(); window.location.hash = href;
        }
      };
      // An HTML file picker belongs to the window with user activation.
      // Keep that window alive across the OS dialog's focus change.
      const fileDialog = (event: Event) => {
        const input = event.target as HTMLInputElement;
        if (input.tagName !== 'INPUT' || input.type !== 'file') return;
        if (event.type === 'click' && !view.navigator.userActivation.isActive) return;
        bridge.setCommandPopupFileDialog?.(popupName, event.type === 'click');
      };
      session.current = {name:popupName, view, cleanup:() => {
        window.clearTimeout(stylesTimer);
        view.cancelAnimationFrame(frame); observer.disconnect(); changes.disconnect(); theme.disconnect();
        view.removeEventListener('pagehide', leave);
        doc.removeEventListener('toggle', toggle, true); doc.removeEventListener('click', navigate);
        for (const event of ['click','change','cancel']) doc.removeEventListener(event, fileDialog, true);
        document.removeEventListener('pointerdown', outside, true);
        document.removeEventListener('focusin', ownerFocus, true);
        document.removeEventListener('keydown', ownerEscape, true);
        document.removeEventListener('toggle', ownerDialog, true);
      }};
      doc.body.className = className;
      doc.body.append(container);
      view.addEventListener('pagehide', leave);
      doc.addEventListener('toggle', toggle, true); doc.addEventListener('click', navigate);
      for (const event of ['click','change','cancel']) doc.addEventListener(event, fileDialog, true);
      document.addEventListener('pointerdown', outside, true);
      document.addEventListener('focusin', ownerFocus, true);
      document.addEventListener('keydown', ownerEscape, true);
      document.addEventListener('toggle', ownerDialog, true);
      await Promise.race([styles,new Promise<never>((_,reject)=>{
        stylesTimer = window.setTimeout(()=>reject(new Error('command_popup_stylesheet_unavailable')),3000);
      })]);
      window.clearTimeout(stylesTimer);
      if (request !== sequence.current || session.current?.view !== view) return;
      card.showPopover();
      observer.observe(card.firstElementChild ?? card);
      changes.observe(card,{subtree:true,childList:true,characterData:true});
      fit(); schedule();
    } catch {
      const ownsRequest = request === sequence.current;
      if (name && session.current?.name === name) dismiss();
      else if (name) void bridge.dismissCommandPopup(name).catch(() => {});
      // A display or OS may deny a new window. The existing inline menu can
      // still be scrolled in place; this fallback never resizes the composer.
      if (ownsRequest && trigger.isConnected) card.showPopover();
    } finally {
      if (request === sequence.current) pending.current = false;
    }
  };
  return {container:supported ? container : null, available, show, dismiss, session, pending};
}
