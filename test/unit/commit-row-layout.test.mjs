import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  commitTextIndent, compactRefs, COMPACT_BADGE_MAX, COMPACT_GRAPH_RATIO, COMPACT_MIN_W,
  COMPACT_ROW_H, fitCompactGraph, graphMaxUnits, orderCommitRefs, ROW_PADDING_X,
} from '../../lib/testkit.mjs'

describe('compact commit row layout', () => {
  it('keeps the phone breakpoint and touch-friendly row height explicit', () => {
    assert.equal(COMPACT_MIN_W, 680)
    assert.equal(COMPACT_ROW_H, 56)
    assert.equal(COMPACT_GRAPH_RATIO, 0.4)
    assert.equal(COMPACT_BADGE_MAX, 1)
  })

  it('leaves a single-lane graph at natural pitch on a phone width', () => {
    // One rail: commitLeftMargin = 18 units. Screenshot content width ≈ 340px.
    const fit = fitCompactGraph(18, 340)
    assert.equal(fit.xFactor, 1)
    assert.equal(fit.svgWidth, 29)
    // Text padding is the desktop formula; including row padding it starts at 32.9px.
    const indent = commitTextIndent(18, fit.xFactor)
    assert.ok(Math.abs(indent - 22.9) < 1e-9)
    assert.ok(Math.abs(ROW_PADDING_X + indent - 32.9) < 1e-9)
    // Text starts after the node, and the start is well under the 40% cap.
    assert.ok(ROW_PADDING_X + indent > 10.5 + 5)
    assert.ok(ROW_PADDING_X + indent < 340 * COMPACT_GRAPH_RATIO)
  })

  it('caps a wide multi-lane graph at 40% and compresses lanes proportionally', () => {
    const fit = fitCompactGraph(150, 340)
    const natural = 150 * 1.05
    assert.ok(fit.xFactor < 1)
    assert.ok(Math.abs(fit.xFactor - (340 * 0.4 - 14) / natural) < 1e-9)
    assert.equal(fit.svgWidth, 132)
    // The widest row starts its text exactly at the 40% cap.
    const maxStart = ROW_PADDING_X + commitTextIndent(150, fit.xFactor)
    assert.ok(Math.abs(maxStart - 136) < 1e-9)
    // Rightmost node (last lane = margin minus the 8-unit message gap) still
    // sits before the text with room for its radius.
    const rightmostNode = (150 - 8) * 1.05 * fit.xFactor
    assert.ok(rightmostNode + 5 < maxStart)
  })

  it('does not compress when the list is wide enough for the natural graph', () => {
    const fit = fitCompactGraph(150, 900)
    assert.equal(fit.xFactor, 1)
    assert.equal(fit.svgWidth, Math.ceil(150 * 1.05) + 10)
    assert.ok(Math.abs(ROW_PADDING_X + commitTextIndent(150, fit.xFactor) - 171.5) < 1e-9)
  })

  it('keeps natural geometry before the list has been measured', () => {
    const fit = fitCompactGraph(150, 0)
    assert.equal(fit.xFactor, 1)
    assert.equal(fit.svgWidth, Math.ceil(150 * 1.05) + 10)
    assert.ok(Math.abs(commitTextIndent(150) - 161.5) < 1e-9)
    const empty = fitCompactGraph(0, 340)
    assert.equal(empty.xFactor, 1)
    assert.equal(empty.svgWidth, 10)
    assert.equal(commitTextIndent(0), 4)
  })

  it('indents every row from its own rightmost lane, exactly like the desktop rows', () => {
    // A linear row has margin 18, a two-lane row 30; desktop uses each row's own value.
    const margins = [18, 30, 18]
    const desktop = margins.map((m) => commitTextIndent(m))
    assert.deepEqual(desktop.map((v) => Math.round(v * 10) / 10), [22.9, 35.5, 22.9])
    // At natural pitch compact rows reuse the desktop padding unchanged.
    const fit = fitCompactGraph(30, 340)
    assert.equal(fit.xFactor, 1)
    assert.deepEqual(margins.map((m) => commitTextIndent(m, fit.xFactor)), desktop)
    // Distance from each row's rightmost lane to its text is constant (22.4px),
    // so a short row hugs its own rail instead of inheriting the widest row's gutter.
    const gaps = margins.map((m, i) => ROW_PADDING_X + desktop[i] - (m - 8) * 1.05)
    for (const gap of gaps) assert.ok(Math.abs(gap - 22.4) < 1e-9)
  })

  it('scales per-row indents with the compressed lane pitch on a capped graph', () => {
    const fit = fitCompactGraph(150, 340)
    const shortRow = commitTextIndent(18, fit.xFactor)
    const wideRow = commitTextIndent(150, fit.xFactor)
    assert.ok(shortRow < wideRow)
    assert.ok(Math.abs(shortRow - (18 * 1.05 * fit.xFactor + 4)) < 1e-9)
    assert.ok(ROW_PADDING_X + wideRow <= 340 * COMPACT_GRAPH_RATIO + 1e-9)
  })

  it('measures the graph extent from both row margins and node centres', () => {
    assert.equal(graphMaxUnits({ commitLeftMargin: [10, 20, 12], dots: [{ center: { x: 15 } }, { center: { x: 25 } }, { center: { x: 3 } }] }), 25)
    assert.equal(graphMaxUnits({ commitLeftMargin: [10, 30, 12], dots: [{ center: { x: 15 } }, { center: { x: 25 } }, { center: { x: 3 } }] }), 30)
    assert.equal(graphMaxUnits({ commitLeftMargin: [], dots: [] }), 0)
  })
})

describe('compact ref badge selection', () => {
  const refs = [
    { kind: 'tag', name: 'v1.0', head: false },
    { kind: 'remote', name: 'origin/main', head: false },
    { kind: 'branch', name: 'release', head: false },
    { kind: 'branch', name: 'main', head: true },
    { kind: 'branch', name: 'feature/x', head: false },
  ]

  it('orders badges HEAD, local branch, remote, tag without mutating input', () => {
    const ordered = orderCommitRefs(refs)
    assert.deepEqual(ordered.map((r) => r.name), ['main', 'release', 'feature/x', 'origin/main', 'v1.0'])
    assert.equal(refs[0].name, 'v1.0')
    assert.equal(refs[3].head, true)
  })

  it('shows only the highest-priority badge and folds the rest into +N', () => {
    const picked = compactRefs(refs)
    assert.deepEqual(picked.shown.map((r) => r.name), ['main'])
    assert.deepEqual(picked.hidden.map((r) => r.name), ['release', 'feature/x', 'origin/main', 'v1.0'])
    assert.equal(picked.hidden.length, 4)
    // Input order is untouched for the wide layout.
    assert.equal(refs[0].name, 'v1.0')
  })

  it('handles commits without refs and commits with a single ref', () => {
    assert.deepEqual(compactRefs([]), { shown: [], hidden: [] })
    const onlyTag = [{ kind: 'tag', name: 'v2.0.0', head: false }]
    const picked = compactRefs(onlyTag)
    assert.deepEqual(picked.shown, onlyTag)
    assert.deepEqual(picked.hidden, [])
  })
})
