/**
 * Pure layout decisions for the All Commits list. Kept DOM-free so the
 * compact (phone-width) rules can be covered by node unit tests.
 *
 * Wide mode keeps the original four-column grid. Compact mode switches the
 * row to two lines: the subject owns the first line, refs and metadata share
 * the second. The graph layout itself stays in its original units; only the
 * renderer scales Y (row height) and, when the widest row's graph indent
 * would exceed its share of the list, X (lane pitch). Each row still starts
 * its text right after its own rightmost lane, exactly like the desktop list.
 */
import { GRAPH_X_SCALE } from './graph-plus.ts'
import type { GitRef } from './types.ts'

/**
 * Content width below which rows switch to the two-line layout. The original
 * grid spends 332px on author/hash/date, and rows with several refs or a wide
 * graph indent leave the subject under ~100px at 680px, so the switch happens
 * before that: a phone, a split view, or a desktop panel squeezed by its side
 * panes all get the readable layout.
 */
export const COMPACT_MIN_W = 680
/** Compact row height in px: two lines plus breathing room for touch. */
export const COMPACT_ROW_H = 56
/** Horizontal row padding in px (matches `.gp-commit-row`). */
export const ROW_PADDING_X = 10
/** Gap between the row's graph indent and the text, in px (matches desktop). */
const MESSAGE_GAP_X = 4
/** Compact mode never gives the graph more than this share of the list. */
export const COMPACT_GRAPH_RATIO = 0.4
/** Compact mode shows one ref badge inline; the rest collapse to "+N". */
export const COMPACT_BADGE_MAX = 1

export interface CompactGraphFit {
  /** Multiplier applied to lane X coordinates (1 = natural width). */
  readonly xFactor: number
  /** Width in px of the overlay SVG. */
  readonly svgWidth: number
}

/**
 * Left padding for a commit's text, in px inside the row's content box.
 * `commitLeftMargin` is the rightmost active lane on that row plus the
 * message gap, so this is the same distance the desktop four-column rows use.
 * Compact rows pass the graph's X compression factor so a capped wide graph
 * keeps the text aligned with its compressed lanes.
 */
export function commitTextIndent(marginUnits: number, xFactor = 1): number {
  return Math.max(0, marginUnits) * GRAPH_X_SCALE * xFactor + MESSAGE_GAP_X
}

/**
 * Rightmost extent of the graph in layout units. `commitLeftMargin` already
 * includes the message gap after the rightmost lane, so it usually wins.
 */
export function graphMaxUnits(graph: {
  readonly commitLeftMargin: readonly number[]
  readonly dots: readonly { readonly center: { readonly x: number } }[]
}): number {
  let max = 0
  for (const m of graph.commitLeftMargin) if (m > max) max = m
  for (const d of graph.dots) if (d.center.x > max) max = d.center.x
  return max
}

/**
 * Fit the graph's widest row into COMPACT_GRAPH_RATIO of the list. Natural
 * width is used while it fits; beyond that lanes are compressed
 * proportionally so even the widest row keeps the rest of the row for text.
 * The single-lane case is always below the cap at real phone widths, so it
 * renders unscaled.
 */
export function fitCompactGraph(maxUnits: number, listWidth: number): CompactGraphFit {
  const natural = Math.max(0, maxUnits) * GRAPH_X_SCALE
  // Not measured yet: keep the natural graph instead of collapsing it.
  if (!(listWidth > 0)) {
    return { xFactor: 1, svgWidth: Math.ceil(natural) + 10 }
  }
  const cap = Math.max(0, listWidth) * COMPACT_GRAPH_RATIO
  const budget = Math.max(0, cap - ROW_PADDING_X - MESSAGE_GAP_X)
  const xFactor = natural > budget && natural > 0 ? budget / natural : 1
  const scaled = natural * xFactor
  return {
    xFactor,
    svgWidth: Math.ceil(scaled) + 10,
  }
}

function refRank(r: GitRef): number {
  if (r.head) return 0
  if (r.kind === 'branch') return 1
  if (r.kind === 'remote') return 2
  if (r.kind === 'tag') return 3
  return 4
}

/** Badge order shared by wide and compact rows: HEAD, branch, remote, tag. */
export function orderCommitRefs(refs: readonly GitRef[]): GitRef[] {
  return [...refs].sort((a, b) => refRank(a) - refRank(b))
}

export interface CompactRefs {
  /** Badges shown inline, highest priority first. */
  readonly shown: readonly GitRef[]
  /** Badges folded into the "+N" counter. */
  readonly hidden: readonly GitRef[]
}

export function compactRefs(refs: readonly GitRef[]): CompactRefs {
  const ordered = orderCommitRefs(refs)
  return { shown: ordered.slice(0, COMPACT_BADGE_MAX), hidden: ordered.slice(COMPACT_BADGE_MAX) }
}
