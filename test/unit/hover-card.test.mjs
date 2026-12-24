import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  HOVER_CARD_GAP_X, HOVER_CARD_GAP_Y, HOVER_CARD_MARGIN, HOVER_CARD_MAX_HEIGHT_RATIO,
  HOVER_CARD_MAX_WIDTH, isHoverPointer, placeHoverCard,
} from '../../lib/testkit.mjs'

describe('commit hover card placement', () => {
  it('opens only for a real mouse pointer, never for touch or pen', () => {
    assert.equal(isHoverPointer('mouse'), true)
    assert.equal(isHoverPointer('touch'), false)
    assert.equal(isHoverPointer('pen'), false)
    assert.equal(isHoverPointer(undefined), false)
    assert.equal(isHoverPointer(''), false)
  })

  it('keeps the desktop placement unchanged when there is plenty of room', () => {
    const p = placeHoverCard({ x: 100, y: 200 }, { width: 1200, height: 900 })
    assert.equal(p.side, 'below')
    assert.equal(p.left, 100 + HOVER_CARD_GAP_X)
    assert.equal(p.top, 200 + HOVER_CARD_GAP_Y)
    assert.equal(p.maxWidth, HOVER_CARD_MAX_WIDTH)
    assert.equal(p.width, undefined)
    assert.equal(p.maxHeight, 900 * HOVER_CARD_MAX_HEIGHT_RATIO)
    assert.equal(p.maxHeight, 540)
  })

  it('pulls the card left when the pointer is near the desktop right edge', () => {
    const p = placeHoverCard({ x: 1190, y: 200 }, { width: 1200, height: 900 })
    assert.equal(p.left, 1200 - HOVER_CARD_MARGIN - HOVER_CARD_MAX_WIDTH)
    assert.equal(p.left, 728)
    assert.ok(p.left >= HOVER_CARD_MARGIN)
    assert.ok(p.left + HOVER_CARD_MAX_WIDTH <= 1200 - HOVER_CARD_MARGIN)
  })

  it('shrinks to the viewport on a phone-width window instead of clipping its left side', () => {
    // Screenshot case: viewport 386px wide, maxWidth 460 used to give left = -86.
    const p = placeHoverCard({ x: 200, y: 200 }, { width: 386, height: 844 })
    assert.equal(p.side, 'below')
    assert.equal(p.maxWidth, 362)
    assert.equal(p.width, 362)
    assert.equal(p.left, 12)
    assert.ok(p.left >= HOVER_CARD_MARGIN)
    assert.equal(p.left + p.width, 386 - HOVER_CARD_MARGIN)
    assert.equal(p.top, 214)
    assert.equal(p.maxHeight, 844 * HOVER_CARD_MAX_HEIGHT_RATIO)
  })

  it('never produces a negative left edge, even at the pointer origin', () => {
    for (const x of [0, 1, 5, 100, 300, 385, 500]) {
      const p = placeHoverCard({ x, y: 100 }, { width: 386, height: 844 })
      assert.ok(p.left >= HOVER_CARD_MARGIN, `x=${x} left=${p.left}`)
      assert.ok(p.left + p.width <= 386 - HOVER_CARD_MARGIN + 1e-9, `x=${x} right=${p.left + p.width}`)
      assert.equal(p.maxWidth, 362)
    }
  })

  it('flips above the pointer when less than 160px remains below it', () => {
    const p = placeHoverCard({ x: 100, y: 750 }, { width: 1200, height: 900 })
    assert.equal(p.side, 'above')
    assert.equal(p.bottom, 900 - (750 - HOVER_CARD_GAP_Y))
    assert.equal(p.bottom, 164)
    // Bottom edge sits 14px above the pointer; the tallest card still fits on screen.
    assert.equal(900 - p.bottom, 750 - HOVER_CARD_GAP_Y)
    assert.ok(900 - p.bottom - p.maxHeight >= HOVER_CARD_MARGIN)
    assert.equal(p.maxHeight, 540)
  })

  it('stays below and limits its height to the space left when there is enough room', () => {
    const p = placeHoverCard({ x: 100, y: 620 }, { width: 1200, height: 900 })
    assert.equal(p.side, 'below')
    assert.equal(p.top, 634)
    assert.equal(p.maxHeight, 900 - HOVER_CARD_MARGIN - 634)
    assert.equal(p.maxHeight, 254)
    assert.equal(p.top + p.maxHeight, 900 - HOVER_CARD_MARGIN)
  })

  it('keeps a narrow low hover inside the viewport on both axes', () => {
    const p = placeHoverCard({ x: 480, y: 680 }, { width: 500, height: 700 })
    assert.equal(p.side, 'above')
    assert.equal(p.left, 28)
    assert.equal(p.maxWidth, 460)
    assert.equal(p.bottom, 34)
    assert.ok(p.left >= HOVER_CARD_MARGIN)
    assert.ok(p.left + p.maxWidth <= 500 - HOVER_CARD_MARGIN)
    assert.ok(700 - p.bottom <= 700 - HOVER_CARD_MARGIN)
    assert.ok(700 - p.bottom - p.maxHeight >= HOVER_CARD_MARGIN)
  })

  it('picks the roomier side on very small viewports and never returns a negative height', () => {
    const below = placeHoverCard({ x: 100, y: 100 }, { width: 200, height: 200 })
    assert.equal(below.side, 'below')
    assert.equal(below.top, 114)
    assert.equal(below.maxHeight, 74)
    assert.ok(below.top + below.maxHeight <= 200 - HOVER_CARD_MARGIN)
    const above = placeHoverCard({ x: 100, y: 120 }, { width: 200, height: 200 })
    assert.equal(above.side, 'above')
    assert.equal(above.maxHeight, 94)
    assert.ok(200 - above.bottom - above.maxHeight >= HOVER_CARD_MARGIN - 1e-9)
    const zero = placeHoverCard({ x: 0, y: 0 }, { width: 0, height: 0 })
    assert.ok(zero.maxWidth >= 0 && zero.maxHeight >= 0)
  })
})
