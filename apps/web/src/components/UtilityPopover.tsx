import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {createPortal} from 'react-dom';
import {useCommandPopup} from './useCommandPopup';

export type PopoverPlacement = {x:number; y:number; placement:'above'|'below'; width:number; maxHeight:number};

/** Nonmodal utilities only. Consequential confirmations keep their dialog contract. */
export function UtilityPopover({ label, trigger, triggerDescriptionId, triggerTooltip = true, externalOpen = false, children, className = '', triggerClassName = 'text-button', panelClassName = '', align = 'start', compact = false, panelTabIndex = 0, anchorToTrigger = false, preferredHeight, preferredWidth, onOpenChange, onOpenRequest, defaultOpen = false, floatInCommandWindow = false }: {
  label: string; trigger?: ReactNode; children: ReactNode; className?: string;
  triggerClassName?: string; triggerDescriptionId?: string; panelClassName?: string; align?: 'start' | 'end';
  onOpenChange?: (open: boolean, panel: HTMLDivElement) => void;
  onOpenRequest?: (position:PopoverPlacement,openPanel:()=>void)=>void;
  triggerTooltip?: boolean;
  externalOpen?: boolean;
  compact?: boolean;
  panelTabIndex?: 0 | -1;
  preferredHeight?: number;
  preferredWidth?: number;
  anchorToTrigger?: boolean;
  defaultOpen?: boolean;
  floatInCommandWindow?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const popup = useCommandPopup(floatInCommandWindow, button, panel, align,
    preferredWidth ?? (compact ? 224 : 340), preferredHeight ?? 240, className);
  useLayoutEffect(() => {
    if (!defaultOpen || panel.current?.matches(':popover-open')) return;
    if (popup.available()) void popup.show(); else panel.current?.showPopover();
  }, [defaultOpen]);

  const measure = useCallback(():PopoverPlacement|undefined => {
    if (!button.current || !panel.current) return;
    const doc = panel.current.ownerDocument;
    if (doc.documentElement.hasAttribute('data-command-popup')) {
      const view = doc.defaultView!;
      return {x:0,y:0,placement:'below',width:view.innerWidth,maxHeight:view.innerHeight};
    }
    const anchor = button.current.getBoundingClientRect();
    // Composer utilities belong beside the editor, including nested menus.
    // Anchoring a submenu to a control inside its parent can otherwise cover
    // the draft and prevent outside-click dismissal in a centered new chat.
    const verticalAnchor = anchorToTrigger ? anchor : button.current.closest('.composer')?.getBoundingClientRect() ?? anchor;
    const viewport = window.visualViewport;
    const left = viewport?.offsetLeft ?? 0, top = viewport?.offsetTop ?? 0;
    const width = viewport?.width ?? window.innerWidth, height = viewport?.height ?? window.innerHeight;
    const margin = 12, gap = 8;
    if (anchor.bottom <= top || anchor.top >= top + height || anchor.right <= left || anchor.left >= left + width) {
      return;
    }
    const sidebar = document.documentElement.hasAttribute('data-native-terminal-visible') ? button.current.closest('.sidebar')?.getBoundingClientRect() : undefined;
    // Native terminal surfaces cannot be covered with CSS. Fit ordinary sidebar
    // menus beside them; larger overlays are handled by the desktop host.
    const besideTerminal = sidebar && sidebar.width >= 200;
    const areaLeft = besideTerminal ? Math.max(left, sidebar.left) : left;
    const areaRight = besideTerminal ? Math.min(left + width, sidebar.right) : left + width;
    const panelWidth = Math.min(preferredWidth ?? (compact ? 224 : 340), Math.max(0, areaRight - areaLeft - 2 * margin));
    const above = Math.max(0, verticalAnchor.top - top - margin - gap);
    const below = Math.max(0, top + height - verticalAnchor.bottom - margin - gap);
    // Composite panels scroll internally; their clipped outer height is not
    // their desired height and must not flip placement after layout shrinks.
    const upwards = below < Math.min(preferredHeight ?? panel.current.scrollHeight, 360) && above > below;
    const space = Math.max(above, below);
    // At extreme zoom or short height, use the viewport rather than an unusable sliver.
    const overlay = space < 100;
    const rightAligned = (getComputedStyle(button.current).direction === 'rtl') !== (align === 'end');
    const start = rightAligned ? anchor.right - panelWidth : anchor.left;
    const x = Math.max(areaLeft + margin, Math.min(start, areaRight - panelWidth - margin));
    const shell = button.current.closest<HTMLElement>('.composer')?.closest<HTMLElement>('.command-window[data-menu-edge]');
    if (shell) {
      const reserve = Math.min(height, parseFloat(shell.style.getPropertyValue('--command-menu-reserve')));
      if (reserve >= 80) {
        const edge = shell.dataset.menuEdge === 'above' ? 'above' : 'below';
        // All layers, including a nested Agent picker, use the strip made
        // available by the host. Keep the draft and its trigger in place.
        return {x, y:top + (edge === 'above' ? reserve-gap : height-reserve+gap), placement:edge,
          width:panelWidth, maxHeight:reserve - 2*gap};
      }
    }
    return {
      x,
      y:overlay ? top + margin : upwards ? verticalAnchor.top - gap : verticalAnchor.bottom + gap,
      placement:!overlay && upwards ? 'above':'below', width:panelWidth,
      maxHeight:overlay ? Math.max(0, height - 2 * margin) : upwards ? above : below,
    };
  }, [align, compact, preferredHeight, preferredWidth, anchorToTrigger]);

  const closeOnEscape = useCallback((event: KeyboardEvent) => {
    const card = panel.current;
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || !card?.matches(':popover-open') || card.querySelector(':popover-open')) return;
    // Let an active dialog or nested popover complete its own interaction.
    const modal = card.ownerDocument.activeElement?.closest('dialog:modal');
    if (modal && !modal.contains(card)) return;
    event.preventDefault();
    card.hidePopover();
    button.current?.focus({preventScroll:true});
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      if (!panel.current) return;
      const bounds = measure();
      if (!bounds) { panel.current.hidePopover(); return; }
      panel.current.toggleAttribute('data-narrow-panel', bounds.width < 280);
      panel.current.toggleAttribute('data-short-panel', bounds.maxHeight < 160);
      Object.assign(panel.current.style, {
        width: `${bounds.width}px`, left: `${bounds.x}px`,
        top: bounds.placement === 'above' ? 'auto' : `${bounds.y}px`,
        bottom: bounds.placement === 'above' ? `${window.innerHeight - bounds.y}px` : 'auto',
        maxHeight: `min(${bounds.maxHeight}px, var(--utility-panel-max-height, 100vh))`,
      });
    };
    position();
    let frame = 0;
    const schedulePosition = () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; position(); });
    };
    schedulePosition();
    const observer = new ResizeObserver(schedulePosition);
    if (content.current) observer.observe(content.current);
    // Language/direction can change without changing the panel's dimensions.
    const direction = new MutationObserver(schedulePosition);
    direction.observe(document.documentElement, { attributes: true, attributeFilter: ['dir', 'data-native-terminal-visible'] });
    const shell = button.current?.closest('.command-window');
    if (shell) direction.observe(shell, {attributes:true, attributeFilter:['data-menu-edge','style']});
    window.addEventListener('resize', schedulePosition);
    // Scrolls from the panel/content must not recalculate placement. Otherwise
    // changing max-height/edges during wheel or keyboard scrolling can reset it.
    const scroll = (event: Event) => {
      if (event.target instanceof Node && panel.current?.contains(event.target)) return;
      schedulePosition();
    };
    window.addEventListener('scroll', scroll, true);
    const dismiss = () => panel.current?.hidePopover();
    window.addEventListener('hashchange', dismiss);
    const keyWindow = panel.current?.ownerDocument.defaultView ?? window;
    keyWindow.addEventListener('keydown', closeOnEscape);
    if (keyWindow !== window) keyWindow.addEventListener('resize', schedulePosition);
    window.visualViewport?.addEventListener('resize', schedulePosition);
    window.visualViewport?.addEventListener('scroll', schedulePosition);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect(); direction.disconnect();
      window.removeEventListener('resize', schedulePosition);
      window.removeEventListener('scroll', scroll, true);
      window.removeEventListener('hashchange', dismiss);
      keyWindow.removeEventListener('keydown', closeOnEscape);
      if (keyWindow !== window) keyWindow.removeEventListener('resize', schedulePosition);
      window.visualViewport?.removeEventListener('resize', schedulePosition);
      window.visualViewport?.removeEventListener('scroll', schedulePosition);
    };
  }, [open, measure, closeOnEscape]);

  const card = <div ref={panel} id={id} className={`utility-popover-panel ${compact ? 'utility-action-panel' : ''} ${panelClassName}`} popover="auto" role="region" aria-label={label} tabIndex={panelTabIndex}
      onKeyDown={event => {
        if (event.key === 'Escape') { closeOnEscape(event.nativeEvent); return; }
        // Chromium/Electron do not consistently give a focused generic region
        // native scroll keys. Only handle the region itself, never its controls.
        if (event.target !== event.currentTarget) return;
        const el = event.currentTarget, page = Math.max(40, el.clientHeight - 32);
        const top = ({ Home: 0, End: el.scrollHeight, PageUp: el.scrollTop - page,
          PageDown: el.scrollTop + page, ArrowUp: el.scrollTop - 40, ArrowDown: el.scrollTop + 40 } as Record<string, number>)[event.key];
        if (top !== undefined) { event.preventDefault(); el.scrollTop = top; }
      }}
      onBeforeToggle={event => { if (event.target === event.currentTarget) setOpen(event.newState === 'open'); }}
      onChangeCapture={event=>{
        const input=event.target as HTMLInputElement;
        if(input.tagName==='INPUT' && input.type==='file' && input.files?.length && input.closest('[popover]')===panel.current && panel.current?.matches(':popover-open')){
          panel.current.hidePopover();
          const composer=button.current?.closest('.composer')?.querySelector<HTMLTextAreaElement>('textarea');
          (composer ?? button.current)?.focus({preventScroll:true});
        }
      }}
      onClick={event => { if ((event.target as Element).closest('a[href],[data-popover-dismiss]')) {panel.current?.hidePopover();if((event.target as Element).closest('[data-popover-dismiss]'))button.current?.focus();} }}
      onToggle={event => { if (event.target === event.currentTarget) onOpenChange?.(event.newState === 'open', event.currentTarget); }}>
      <div ref={content} className="utility-popover-content">{children}</div>
    </div>;
  return <div className={`utility-popover ${className}`}>
    <button ref={button} type="button" className={triggerClassName} title={triggerTooltip ? label : undefined} aria-label={label} aria-describedby={triggerDescriptionId}
      popoverTarget={id} aria-expanded={open || externalOpen} aria-controls={externalOpen || popup.session.current ? undefined : id} onClick={event=>{
        if(popup.available()) {
          event.preventDefault();
          if(popup.pending.current || popup.session.current) popup.dismiss(true);
          else if (panel.current?.matches(':popover-open')) panel.current.hidePopover();
          else void popup.show();
          return;
        }
        if(!onOpenRequest||!panel.current||panel.current.matches(':popover-open'))return;
        event.preventDefault();
        const bounds=measure();
        if(bounds)onOpenRequest(bounds,()=>{if(panel.current?.isConnected)panel.current.showPopover();});
      }}>{trigger ?? label}</button>
    {popup.container ? createPortal(card,popup.container) : card}
  </div>;
}
