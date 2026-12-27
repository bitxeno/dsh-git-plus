import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { DOUBLE_TAP_MS, DOUBLE_TAP_DISTANCE_PX, isDoubleTap } from '../../lib/testkit.mjs'

const first = { key: 'src/a.ts:w', time: 1000, x: 100, y: 40 }

describe('isDoubleTap', () => {
  it('accepts a second tap on the same row within the time and distance budget', () => {
    assert.equal(isDoubleTap(first, { ...first, time: 1000 + DOUBLE_TAP_MS, x: 100 + DOUBLE_TAP_DISTANCE_PX }), true)
  })

  it('rejects a different row, even at the same position and time', () => {
    assert.equal(isDoubleTap(first, { ...first, key: 'src/a.ts:s', time: 1100 }), false)
  })

  it('rejects a slow second tap or a long drag', () => {
    assert.equal(isDoubleTap(first, { ...first, time: 1000 + DOUBLE_TAP_MS + 1 }), false)
    assert.equal(isDoubleTap(first, { ...first, time: 1100, x: 100 + DOUBLE_TAP_DISTANCE_PX + 1 }), false)
    assert.equal(isDoubleTap(first, { ...first, time: 1100, y: 40 - DOUBLE_TAP_DISTANCE_PX - 1 }), false)
  })

  it('requires a previous tap and ignores a backwards clock', () => {
    assert.equal(isDoubleTap(null, first), false)
    assert.equal(isDoubleTap(first, { ...first, time: 999 }), false)
  })
})
