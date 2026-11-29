import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/** Nonmodal utilities only. Consequential confirmations keep their dialog contract. */
export function UtilityPopover({ label, trigger, children, className = '', triggerClassName = 'text-button', panelClassName = '', align = 'start', compact = false, panelTabIndex = 0, anchorToTrigger = false, preferredHeight, onOpenChange, defaultOpen = false }: {
  label: string; trigger?: ReactNode; children: ReactNode; className?: string;
  triggerClassName?: string; panelClassName?: string; align?: 'start' | 'end';
  onOpenChange?: (open: boolean) => void;
  compact?: boolean;
  panelTabIndex?: 0 | -1;
  preferredHeight?: number;
  anchorToTrigger?: boolean;
  defaultOpen?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (defaultOpen) panel.current?.showPopover(); }, [defaultOpen]);

  useLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      if (!button.current || !panel.current) return;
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
        panel.current.hidePopover();
        return;
      }
      const sidebar = document.documentElement.hasAttribute('data-native-terminal-visible') ? button.current.closest('.sidebar')?.getBoundingClientRect() : undefined;
      // Native terminal surfaces cannot be covered with CSS. Fit ordinary sidebar
      // menus beside them; larger overlays are handled by the desktop host.
      const besideTerminal = sidebar && sidebar.width >= 200;
      const areaLeft = besideTerminal ? Math.max(left, sidebar.left) : left;
      const areaRight = besideTerminal ? Math.min(left + width, sidebar.right) : left + width;
      const panelWidth = Math.min(compact ? 224 : 340, Math.max(0, areaRight - areaLeft - 2 * margin));
      panel.current.toggleAttribute('data-narrow-panel', panelWidth < 280);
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
      Object.assign(panel.current.style, {
        width: `${panelWidth}px`, left: `${Math.max(areaLeft + margin, Math.min(start, areaRight - panelWidth - margin))}px`,
        top: overlay ? `${top + margin}px` : upwards ? 'auto' : `${verticalAnchor.bottom + gap}px`,
        bottom: !overlay && upwards ? `${window.innerHeight - verticalAnchor.top + gap}px` : 'auto',
        maxHeight: `min(${overlay ? Math.max(0, height - 2 * margin) : upwards ? above : below}px, var(--utility-panel-max-height, 100vh))`,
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
    const escape = (event: KeyboardEvent) => {
      // A dialog opened from this popover owns Escape. Closing its ancestor
      // popover first hides the still-open modal and strands keyboard focus.
      const modal = document.activeElement?.closest('dialog:modal');
      if (modal && !modal.contains(panel.current)) return;
      if (event.key !== 'Escape' || event.defaultPrevented || !panel.current?.matches(':popover-open') || panel.current.querySelector(':popover-open')) return;
      event.preventDefault(); panel.current.hidePopover(); button.current?.focus();
    };
    window.addEventListener('keydown', escape);
    window.visualViewport?.addEventListener('resize', schedulePosition);
    window.visualViewport?.addEventListener('scroll', schedulePosition);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect(); direction.disconnect();
      window.removeEventListener('resize', schedulePosition);
      window.removeEventListener('scroll', scroll, true);
      window.removeEventListener('hashchange', dismiss);
      window.removeEventListener('keydown', escape);
      window.visualViewport?.removeEventListener('resize', schedulePosition);
      window.visualViewport?.removeEventListener('scroll', schedulePosition);
    };
  }, [open, align, compact, preferredHeight, anchorToTrigger]);

  return <div className={`utility-popover ${className}`}>
    <button ref={button} type="button" className={triggerClassName} title={label} aria-label={label}
      popoverTarget={id} aria-expanded={open} aria-controls={id}>{trigger ?? label}</button>
    <div ref={panel} id={id} className={`utility-popover-panel ${compact ? 'utility-action-panel' : ''} ${panelClassName}`} popover="auto" role="region" aria-label={label} tabIndex={panelTabIndex}
      onKeyDown={event => {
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
        const input=event.target;
        if(input instanceof HTMLInputElement && input.type==='file' && input.files?.length && input.closest('[popover]')===panel.current && panel.current?.matches(':popover-open')){
          panel.current.hidePopover();
          const composer=button.current?.closest('.composer')?.querySelector<HTMLTextAreaElement>('textarea');
          (composer ?? button.current)?.focus({preventScroll:true});
        }
      }}
      onClick={event => { if ((event.target as Element).closest('a[href],[data-popover-dismiss]')) {panel.current?.hidePopover();if((event.target as Element).closest('[data-popover-dismiss]'))button.current?.focus();} }}
      onToggle={event => { if (event.target === event.currentTarget) onOpenChange?.(event.newState === 'open'); }}>
      <div ref={content} className="utility-popover-content">{children}</div>
    </div>
  </div>;
}
