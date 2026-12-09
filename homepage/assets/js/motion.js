// Small shared pieces of motion plumbing.

export const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

/** Fast away, long settle: the same curve as --ease-out in the stylesheet. */
const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t));

/** Wraps `task` so it runs at most once per animation frame. */
export function oncePerFrame(task) {
  let queued = false;
  return () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      task();
    });
  };
}

/**
 * Calls `onProgress` on every frame for `duration` milliseconds, with an eased value from 0 to 1.
 * The tween stops early if `onProgress` returns false.
 */
export function tween(duration, onProgress) {
  const startedAt = performance.now();
  const step = (now) => {
    const elapsed = Math.min(1, (now - startedAt) / duration);
    const wantsMore = onProgress(easeOutExpo(elapsed)) !== false;
    if (wantsMore && elapsed < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
