/**
 * Pure presentation rules for the file-diff detail layer. Kept free of React
 * and DOM so the compact (phone / narrow pane) behaviour is unit-testable.
 */
import type { DiffMode } from './DiffView'

/** All layouts offered by the wide file-diff dialog. */
export const WIDE_DIFF_MODES: readonly DiffMode[] = ['unified', 'split', 'before', 'after']
/**
 * Compact layouts: side-by-side is unreadable in a phone-width detail layer,
 * so it is omitted and an inherited `split` preference falls back to unified.
 */
export const COMPACT_DIFF_MODES: readonly DiffMode[] = ['unified', 'before', 'after']

export function diffModeOptions(compact: boolean): readonly DiffMode[] {
  return compact ? COMPACT_DIFF_MODES : WIDE_DIFF_MODES
}

export function effectiveDiffMode(mode: DiffMode, compact: boolean): DiffMode {
  return compact && mode === 'split' ? 'unified' : mode
}

export type DiffPaneState = 'error' | 'loading' | 'ready'

/** A failed request wins over stale text; null text without an error is loading. */
export function diffPaneState(text: string | null, error: boolean): DiffPaneState {
  if (error) return 'error'
  return text === null ? 'loading' : 'ready'
}
