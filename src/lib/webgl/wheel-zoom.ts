/** CSS pixels Firefox reports for one DOM_DELTA_LINE unit. */
const PIXELS_PER_LINE = 16;

/**
 * Pixel budget for a 100ms window.
 * One Chrome mouse notch is about 100px. Firefox and Edge can deliver that
 * same notch as a burst of events, or as a single delta in the thousands.
 * Capping the window keeps one flick near one notch instead of orders of
 * magnitude more zoom.
 */
const PIXEL_BUDGET_PER_100MS = 140;

/** 100px → about 12% zoom. */
const ZOOM_PER_PIXEL = 0.00115;

export function normalizeWheelDelta(delta: number, deltaMode: number, pageHeight: number): number {
  if (deltaMode === 1) return delta * PIXELS_PER_LINE;
  if (deltaMode === 2) return delta * Math.max(1, pageHeight);
  return delta;
}

/** Positive pixels zoom out, matching a downward wheel. */
export function zoomFactorForPixels(pixels: number): number {
  return Math.exp(-pixels * ZOOM_PER_PIXEL);
}

export function createWheelBudget() {
  let windowStart = 0;
  let used = 0;
  let sign = 0;

  return {
    /**
     * Returns the pixels that should actually change the zoom.
     * `deltaY` / `deltaX` follow WheelEvent: use whichever axis carried the gesture.
     */
    take(
      deltaY: number,
      deltaX: number,
      deltaMode: number,
      pageHeight: number,
      time: number,
    ): number {
      const dominant = Math.abs(deltaY) >= Math.abs(deltaX) ? deltaY : deltaX;
      const raw = normalizeWheelDelta(dominant, deltaMode, pageHeight);
      if (raw === 0) return 0;
      const nextSign = Math.sign(raw);
      if (time - windowStart > 100 || nextSign !== sign) {
        windowStart = time;
        used = 0;
        sign = nextSign;
      }
      const room = PIXEL_BUDGET_PER_100MS - used;
      if (room <= 0) return 0;
      const applied = nextSign * Math.min(Math.abs(raw), room);
      used += Math.abs(applied);
      return applied;
    },
  };
}
