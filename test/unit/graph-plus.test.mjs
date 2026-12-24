import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { buildFullGraph, buildPathD, computeCurrentBranchSet, computeRefAncestorSet } from '../../lib/testkit.mjs'

const linear = [
  { hash: 'c3', parents: ['c2'], refs: [{ type: 'head', name: 'main' }] },
  { hash: 'c2', parents: ['c1'], refs: [] },
  { hash: 'c1', parents: [], refs: [] },
]

describe('buildFullGraph (git-graph-plus port)', () => {
  it('lays out a linear history on one rail with a head dot', () => {
    const g = buildFullGraph(linear)
    assert.equal(g.dots.length, 3)
    assert.equal(g.dots[0].type, 'head')
    assert.equal(g.dots[1].type, 'default')
    assert.equal(g.dots[0].center.x, g.dots[1].center.x)
    assert.equal(g.commitLeftMargin.length, 3)
    // no remotes: everything is local-only
    assert.ok(g.dots.every((d) => d.localOnly))
  })
  it('creates a merge link when merging an already-tracked rail', () => {
    // m1 tracks rails a (major) and b; m2 merges b back in -> link.
    const commits = [
      { hash: 'm1', parents: ['a', 'b'], refs: [] },
      { hash: 'm2', parents: ['d', 'b'], refs: [] },
      { hash: 'a', parents: [], refs: [] },
      { hash: 'b', parents: [], refs: [] },
      { hash: 'd', parents: [], refs: [] },
    ]
    const g = buildFullGraph(commits)
    assert.equal(g.dots[0].type, 'merge')
    assert.equal(g.links.length, 1)
  })
  it('marks remote-only commits via the fallback name map', () => {
    const commits = [
      { hash: 'r1', parents: ['l1'], refs: [{ type: 'remote-branch', name: 'main', remote: 'origin' }] },
      { hash: 'l1', parents: [], refs: [{ type: 'branch', name: 'main' }] },
      { hash: 'u1', parents: ['l1'], refs: [{ type: 'branch', name: 'feature' }] },
    ]
    const g = buildFullGraph(commits)
    assert.equal(g.dots[0].remoteTip, true)
    // l1 is an ancestor of the remote tip, so it counts as pushed
    assert.equal(g.dots[1].localOnly, false)
    // u1 is on no remote rail, so it is local-only
    assert.equal(g.dots[2].localOnly, true)
  })
  it('buildPathD draws right turns, S-curves and straight lines', () => {
    assert.equal(buildPathD([{ x: 1, y: 1 }]), '')
    const right = buildPathD([{ x: 1, y: 0 }, { x: 2, y: 1 }])
    assert.ok(right.startsWith('M ') && right.includes('Q'))
    const leftMid = buildPathD([{ x: 3, y: 0 }, { x: 2, y: 1 }, { x: 2, y: 2 }])
    assert.ok(leftMid.includes('C'))
    const straight = buildPathD([{ x: 1, y: 0 }, { x: 1, y: 1 }])
    assert.ok(straight.includes('L'))
  })
  it('buildPathD scales Y for taller compact rows and X for a capped gutter', () => {
    const line = [{ x: 10, y: 0.5 }, { x: 10, y: 1.5 }]
    // Default stays in the original 30px row units.
    assert.equal(buildPathD(line), 'M 10.5 15 L 10.5 45')
    // 56px rows: node centres move from 15/45 to 28/84.
    assert.equal(buildPathD(line, { rowHeight: 56 }), 'M 10.5 28 L 10.5 84')
    // Half lane pitch compresses X without touching the row height.
    assert.equal(buildPathD(line, { rowHeight: 56, xFactor: 0.5 }), 'M 5.25 28 L 5.25 84')
    // The S-curve bend follows the row scale instead of staying a 4px kink.
    const bend = buildPathD([{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 2 }], { rowHeight: 60 })
    assert.ok(bend.includes('C 1.05 38, 0 22, 0 60 L 0 120'))
  })
  it('computeCurrentBranchSet walks HEAD ancestors only', () => {
    const set = computeCurrentBranchSet(linear)
    assert.deepEqual([...set].sort(), ['c1', 'c2', 'c3'])
    assert.deepEqual([...computeCurrentBranchSet([])], [])
  })
  it('computeCurrentBranchSet falls back to a detached HEAD hash', () => {
    const detached = [
      { hash: 'n2', parents: ['c3'], refs: [] },
      ...linear.map((c) => ({ ...c, refs: [] })),
    ]
    assert.deepEqual([...computeCurrentBranchSet(detached)], [])
    const set = computeCurrentBranchSet(detached, 'c3')
    assert.deepEqual([...set].sort(), ['c1', 'c2', 'c3'])
  })
  it('computeRefAncestorSet walks the selected ref ancestry only', () => {
    const commits = [
      { hash: 'f1', parents: ['m1'], refs: [{ type: 'branch', name: 'feature' }] },
      { hash: 'm1', parents: ['b1'], refs: [{ type: 'branch', name: 'main' }] },
      { hash: 'b1', parents: [], refs: [] },
    ]
    assert.deepEqual([...computeRefAncestorSet(commits, 'main')].sort(), ['b1', 'm1'])
    assert.deepEqual([...computeRefAncestorSet(commits, 'feature')].sort(), ['b1', 'f1', 'm1'])
    assert.deepEqual([...computeRefAncestorSet(commits, 'nope')], [])
  })
})
