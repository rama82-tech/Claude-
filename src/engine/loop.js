export function clampDt(dt) {
  return Math.min(Math.max(dt, 0), 0.1);
}

/** Runs update(dt) every animation frame; skips frames while the tab is hidden. */
export function startLoop(update) {
  let raf = 0;
  let last = performance.now();
  let stopped = false;
  const frame = (now) => {
    if (stopped) return;
    raf = requestAnimationFrame(frame);
    const dt = clampDt((now - last) / 1000);
    last = now;
    if (document.hidden) return;
    update(dt);
  };
  raf = requestAnimationFrame(frame);
  return { stop() { stopped = true; cancelAnimationFrame(raf); } };
}
