'use strict';
// A navigation replaces the CSS animation but preserves the desktop window.
// Align before first paint and again if Retry or a motion preference resumes it.
window.OffGridStartupMotion = {
  attach(segment) {
    const startedAt = window.electron?.presentation?.startupStartedAt;
    if (!segment || !Number.isFinite(startedAt)) return;
    const origin = startedAt - performance.timeOrigin;
    const align = () => {
      const scan = segment.getAnimations().find(animation => animation.animationName === 'startup-scan');
      if (scan && scan.startTime !== origin) scan.startTime = origin;
    };
    segment.addEventListener('animationstart', align);
    align();
  }
};
