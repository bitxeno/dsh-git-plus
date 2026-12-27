import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  COMPACT_DIFF_MODES, WIDE_DIFF_MODES, diffModeOptions, effectiveDiffMode, diffPaneState,
} from '../../lib/testkit.mjs'

describe('compact file-diff detail modes', () => {
  it('falls back from an inherited split preference to unified on narrow screens', () => {
    assert.equal(effectiveDiffMode('split', true), 'unified')
  })

  it('keeps every other mode and leaves wide layouts untouched', () => {
    for (const mode of ['unified', 'before', 'after']) {
      assert.equal(effectiveDiffMode(mode, true), mode)
      assert.equal(effectiveDiffMode(mode, false), mode)
    }
    assert.equal(effectiveDiffMode('split', false), 'split')
  })

  it('omits side-by-side from the compact toolbar and offers all modes when wide', () => {
    assert.deepEqual(diffModeOptions(true), ['unified', 'before', 'after'])
    assert.deepEqual(diffModeOptions(false), ['unified', 'split', 'before', 'after'])
    assert.equal(COMPACT_DIFF_MODES.includes('split'), false)
    assert.equal(WIDE_DIFF_MODES.includes('split'), true)
  })
})

describe('file-diff pane state', () => {
  it('shows loading until text arrives, then renders even an empty diff', () => {
    assert.equal(diffPaneState(null, false), 'loading')
    assert.equal(diffPaneState('', false), 'ready')
    assert.equal(diffPaneState('diff --git a/x b/x\n', false), 'ready')
  })

  it('reports failure instead of a blank or empty diff', () => {
    assert.equal(diffPaneState(null, true), 'error')
    assert.equal(diffPaneState('stale text', true), 'error')
  })
})
