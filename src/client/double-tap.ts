/**
 * Pure double-tap recognition for touch rows. Mobile browsers do not reliably
 * synthesize `dblclick` from two taps, so narrow rows detect the gesture from
 * consecutive pointerups on the same row and keep native dblclick for mice.
 */

export interface TapSample {
  /** Row identity: `path:w` / `path:s` for files, `d:<side>:<dir>` for folders. */
  readonly key: string
  /** Milliseconds, monotonic for the comparison that matters. */
  readonly time: number
  readonly x: number
  readonly y: number
}

/** Maximum interval between the two taps of a double tap. */
export const DOUBLE_TAP_MS = 350
/** Maximum pointer travel between the two taps, in CSS pixels. */
export const DOUBLE_TAP_DISTANCE_PX = 24

export function isDoubleTap(previous: TapSample | null, next: TapSample): boolean {
  if (previous === null || previous.key !== next.key) return false
  const elapsed = next.time - previous.time
  if (elapsed < 0 || elapsed > DOUBLE_TAP_MS) return false
  const dx = next.x - previous.x
  const dy = next.y - previous.y
  return dx * dx + dy * dy <= DOUBLE_TAP_DISTANCE_PX * DOUBLE_TAP_DISTANCE_PX
}
