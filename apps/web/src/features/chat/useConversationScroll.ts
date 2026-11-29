import { useLayoutEffect, useRef, useState, type HTMLAttributes } from 'react';

/** Keep following live output until the reader deliberately scrolls away. */
export function useConversationScroll(showWelcome: boolean) {
  const conversationPane = useRef<HTMLDivElement | null>(null);
  const conversationContent = useRef<HTMLDivElement | null>(null);
  const followOutput = useRef(true);
  const userScrollUntil = useRef(0);
  const touchY = useRef<number | undefined>(undefined);
  const [showLatest, setShowLatest] = useState(false);
  const followConversation = () => {
    const pane = conversationPane.current;
    if (!pane || showWelcome) return;
    const bottom = pane.scrollHeight - pane.clientHeight;
    if (!followOutput.current) setShowLatest(bottom - pane.scrollTop > 2);
    else {
      setShowLatest(false);
      if (bottom - pane.scrollTop > 1) pane.scrollTo({ top: bottom, behavior: 'instant' });
    }
  };
  const userScroll = (away = false) => {
    userScrollUntil.current = performance.now() + 1200;
    if (away) followOutput.current = false;
  };
  const scrollEvents: HTMLAttributes<HTMLDivElement> = {
    onWheel: event => userScroll(event.deltaY < 0),
    onTouchStart: event => { touchY.current = event.touches[0]?.clientY; userScroll(); },
    onTouchMove: event => {
      const nextY = event.touches[0]?.clientY;
      userScroll(nextY !== undefined && touchY.current !== undefined && nextY > touchY.current);
      touchY.current = nextY;
    },
    onTouchEnd: () => { touchY.current = undefined; },
    onPointerDown: event => { if (event.target === event.currentTarget) userScroll(); },
    onKeyDown: event => {
      if (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable=true]')) return;
      if (['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].includes(event.key)) {
        userScroll(['ArrowUp','PageUp','Home'].includes(event.key) || (event.key === ' ' && event.shiftKey));
        // Keep transcript endpoints immediate. A native animated Home scroll
        // can otherwise finish after Latest and undo that explicit action.
        if (event.target === event.currentTarget && (event.key === 'Home' || event.key === 'End')) {
          event.preventDefault();
          event.currentTarget.scrollTo({ top: event.key === 'Home' ? 0 : event.currentTarget.scrollHeight, behavior: 'instant' });
        }
      }
    },
    onScroll: event => {
      const pane = event.currentTarget;
      // A small upward gesture is still reading intent. Resume only at the
      // actual bottom, not within the old 100px zone that caught the reader.
      const atBottom = pane.scrollHeight - pane.scrollTop - pane.clientHeight <= 2;
      if (performance.now() <= userScrollUntil.current) {
        followOutput.current = atBottom;
        userScroll();
      }
      setShowLatest(!atBottom && !followOutput.current);
    },
  };
  useLayoutEffect(() => {
    const content = conversationContent.current, pane = conversationPane.current;
    if (!content || !pane) return;
    if (showWelcome) {
      pane.scrollTop = 0;
      setShowLatest(false);
      return;
    }
    const observer = new ResizeObserver(followConversation);
    observer.observe(content);
    observer.observe(pane);
    return () => observer.disconnect();
  }, [showWelcome]);
  return { conversationPane, conversationContent, followOutput, userScrollUntil, showLatest, setShowLatest, followConversation, scrollEvents };
}
