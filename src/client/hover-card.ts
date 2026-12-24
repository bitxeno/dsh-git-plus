/**
 * Placement and input policy for the commit-message hover card. Kept pure so
 * viewport clamping can be unit-tested without a DOM.
 *
 * The card is a mouse-hover affordance. Touch taps already select the row and
 * open the full commit detail below, so a second floating copy would only
 * cover the list; `isHoverPointer` keeps synthesized touch/pen events out.
 * For a real mouse the card stays inside the viewport, even in a narrow
 * desktop window, and flips above the pointer when little room remains below.
 */

export const HOVER_CARD_MAX_WIDTH = 460
export const HOVER_CARD_MARGIN = 12
export const HOVER_CARD_GAP_X = 16
export const HOVER_CARD_GAP_Y = 14
export const HOVER_CARD_MAX_HEIGHT_RATIO = 0.6
/** Below this much free space, the card flips above the pointer instead. */
export const HOVER_CARD_MIN_BELOW = 160

interface HoverCardBox {
  readonly left: number
  readonly maxWidth: number
  readonly maxHeight: number
  /** Set only when the viewport is narrower than the card's preferred width. */
  readonly width?: number
}

export type HoverCardPlacement =
  | (HoverCardBox & { readonly side: 'below'; /** CSS px from viewport top. */ readonly top: number })
  | (HoverCardBox & { readonly side: 'above'; /** CSS px from viewport bottom. */ readonly bottom: number })

export interface HoverCardAnchor {
  readonly x: number
  readonly y: number
}

export interface HoverCardViewport {
  readonly width: number
  readonly height: number
}

/** Only a real mouse hovers; touch taps and pens must not open the card. */
export function isHoverPointer(pointerType: string | undefined): boolean {
  return pointerType === 'mouse'
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

/**
 * Keep the card fully inside the viewport. Width shrinks to fit narrow
 * windows; height is capped at 60vh and at the free space on the chosen side.
 * Below-pointer is preferred until fewer than 160px remain there, then the
 * card anchors above the pointer with the same 14px gap.
 */
export function placeHoverCard(anchor: HoverCardAnchor, viewport: HoverCardViewport): HoverCardPlacement {
  const vw = Math.max(0, viewport.width)
  const vh = Math.max(0, viewport.height)
  const margin = HOVER_CARD_MARGIN
  const maxWidth = Math.max(0, Math.min(HOVER_CARD_MAX_WIDTH, vw - margin * 2))
  const heightCap = Math.max(0, Math.min(vh * HOVER_CARD_MAX_HEIGHT_RATIO, vh - margin * 2))
  const ax = clamp(anchor.x, 0, vw)
  const ay = clamp(anchor.y, 0, vh)

  // Prefer right of the pointer, but never let the card start left of the
  // margin or end past the right edge. Previously a narrow window made the
  // right-edge bound negative, clipping the card's left side off-screen.
  const left = clamp(ax + HOVER_CARD_GAP_X, margin, Math.max(margin, vw - margin - maxWidth))

  const belowTop = ay + HOVER_CARD_GAP_Y
  const spaceBelow = Math.max(0, vh - margin - belowTop)
  const spaceAbove = Math.max(0, ay - HOVER_CARD_GAP_Y - margin)
  const preferBelow = spaceBelow >= Math.min(heightCap, HOVER_CARD_MIN_BELOW) || spaceBelow >= spaceAbove
  // On a narrow window fill the available width so the clamped left edge is
  // predictable; on a wide desktop keep the natural shrink-to-fit width.
  const narrow = maxWidth < HOVER_CARD_MAX_WIDTH ? { width: maxWidth } : {}
  if (preferBelow) {
    return {
      side: 'below',
      left,
      top: belowTop,
      maxWidth,
      maxHeight: Math.min(heightCap, spaceBelow),
      ...narrow,
    }
  }
  return {
    side: 'above',
    left,
    bottom: vh - (ay - HOVER_CARD_GAP_Y),
    maxWidth,
    maxHeight: Math.min(heightCap, spaceAbove),
    ...narrow,
  }
}
