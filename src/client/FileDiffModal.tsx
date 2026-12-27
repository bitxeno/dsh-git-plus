/**
 * File-diff dialog shared by commit details and narrow Local Changes.
 *
 * Wide mode keeps the centered card used by the commit view. Compact mode is a
 * full-screen detail layer for phones: a back button returns to the list,
 * side-by-side text diffing is unavailable, and the toolbar wraps into two
 * touch-sized rows. Both modes share the same request states, retry action,
 * large-diff guard and DiffView renderer.
 */
import { createElement as h, useEffect, useRef } from 'react'
import type { JSX } from 'react'
import { createPortal } from 'react-dom'
import type { GitPanelRemote } from './rpc'
import type { GitKey } from './locales'
import { DiffView, diffSummary, type DiffMode, type ImageDiffSpec } from './DiffView'
import { diffModeOptions, diffPaneState, effectiveDiffMode } from './diff-detail'
import { BackIcon, CloseIcon, FileIcon } from './icons'
import { segButtons } from './seg'
import { Tip } from './Tip'

export interface FileDiffModalProps {
  readonly path: string
  /** Short commit hash, or the local side label (staged / unstaged). */
  readonly badge?: string
  readonly text: string | null
  readonly error: boolean
  readonly mode: DiffMode
  readonly onMode: (mode: DiffMode) => void
  readonly expanded: boolean
  readonly onExpand: (expand: boolean) => void
  readonly onRetry?: () => void
  readonly onClose: () => void
  readonly remote: GitPanelRemote
  readonly sessionId: string
  readonly imageSpec: ImageDiffSpec
  /** Measured narrow layout: full-screen sheet with touch-sized controls. */
  readonly compact?: boolean
  readonly t: (key: GitKey, params?: Record<string, string | number>) => string
}

export function FileDiffModal(props: FileDiffModalProps): JSX.Element | null {
  const { path, badge, text, error, mode, onMode, expanded, onExpand, onRetry, onClose, remote, sessionId, imageSpec, t } = props
  const compact = props.compact === true
  const shownMode = effectiveDiffMode(mode, compact)
  const scrollRef = useRef<HTMLDivElement | null>(null)

  // A different file starts at its first hunk; a background refresh of the
  // same file keeps the reader's position.
  useEffect(() => {
    if (scrollRef.current !== null) scrollRef.current.scrollTop = 0
  }, [path])

  if (typeof document === 'undefined') return null

  const summary = text !== null && text !== '' ? diffSummary(text) : null
  const pane = diffPaneState(text, error)
  const body = pane === 'error'
    ? h('div', { className: 'gp-empty' }, [
      h('span', { key: 'msg' }, t('overview.diffFailed')),
      onRetry !== undefined
        ? h('button', { key: 'retry', type: 'button', className: 'gp-btn gp-btn--primary gp-diff-state__btn', onClick: onRetry }, t('common.retry'))
        : null,
    ])
    : pane === 'loading'
      ? h('div', { className: 'gp-empty' }, t('common.loading'))
      : h(DiffView, { text: text ?? '', mode: shownMode, path, remote, sessionId, imageSpec, t })

  const stats = summary !== null
    ? h('span', { key: 'sum', className: 'gp-modal__sum' }, [
      h('span', { key: 'a', className: 'gp-stats__add' }, `+${summary.add}`), ' ',
      h('span', { key: 'd', className: 'gp-stats__del' }, `\u2212${summary.del}`),
    ])
    : null
  const expandButton = h('button', {
    key: 'expand', type: 'button',
    className: `gp-seg__btn gp-diff__expand${expanded ? ' gp-seg__btn--active' : ''}`,
    disabled: shownMode !== 'split' && shownMode !== 'unified',
    title: t(expanded ? 'diff.collapse' : 'diff.expandAll'),
    'aria-label': t(expanded ? 'diff.collapse' : 'diff.expandAll'),
    onClick: () => onExpand(!expanded),
  }, t(expanded ? 'diff.collapse' : 'diff.expandAll'))
  const modeButtons = h('div', { key: 'seg', className: 'gp-seg', role: 'group' },
    segButtons<DiffMode>(diffModeOptions(compact), shownMode, onMode, (m) => t(`diff.${m}` as GitKey)))
  const scroll = h('div', { key: 'scroll', ref: scrollRef, className: 'gp-modal__scroll' }, body)

  const modal = compact
    ? h('div', { className: 'gp-modal gp-modal--sheet', role: 'dialog', 'aria-modal': true, 'aria-label': path }, [
      h('div', { key: 'bar', className: 'gp-sheet__bar' }, [
        h('button', {
          key: 'back', type: 'button', className: 'gp-icon-btn gp-sheet__back',
          'aria-label': t('common.back'), title: t('common.back'), onClick: onClose,
        }, h(BackIcon, { size: 18 })),
        h('div', { key: 'title', className: 'gp-sheet__title', title: path }, [
          path.includes('/') ? h('span', { key: 'dir', className: 'gp-sheet__dir' }, path.slice(0, path.lastIndexOf('/') + 1)) : null,
          h('span', { key: 'name', className: 'gp-sheet__name' }, path.slice(path.lastIndexOf('/') + 1)),
        ]),
        badge !== undefined && badge !== '' ? h('span', { key: 'badge', className: 'gp-sheet__badge' }, badge) : null,
        stats,
      ]),
      h('div', { key: 'tools', className: 'gp-sheet__tools' }, [expandButton, modeButtons]),
      scroll,
    ])
    : h('div', { className: 'gp-modal', role: 'dialog', 'aria-modal': true, 'aria-label': path }, [
      h('div', { key: 'bar', className: 'gp-modal__bar' }, [
        h('span', { key: 'fileicon', className: 'gp-modal__fileicon' }, h(FileIcon, { size: 15 })),
        h('span', { key: 'path', className: 'gp-modal__path', title: path }, renderPathParts(path)),
        badge !== undefined && badge !== '' ? h('span', { key: 'badge', className: 'gp-modal__hash' }, badge) : null,
        stats,
        expandButton,
        modeButtons,
        h(Tip, {
          key: 'close', label: t('common.close'),
          children: h('button', { type: 'button', className: 'gp-icon-btn gp-modal__close', 'aria-label': t('common.close'), onClick: onClose }, h(CloseIcon, { size: 15 })),
        }),
      ]),
      scroll,
    ])

  return createPortal(h('div', {
    className: `gp-modal-backdrop${compact ? ' gp-modal-backdrop--sheet' : ''}`,
    onClick: (e: { target: unknown; currentTarget: unknown }) => { if (e.target === e.currentTarget) onClose() },
  }, modal), document.body, 'file-diff-modal')
}

/** Split a path into a dimmed directory prefix + emphasized file name. */
function renderPathParts(path: string): JSX.Element[] {
  const slash = path.lastIndexOf('/')
  if (slash < 0) return [h('span', { key: 'n', className: 'gp-modal__name' }, path)]
  return [
    h('span', { key: 'd', className: 'gp-modal__dir' }, path.slice(0, slash + 1)),
    h('span', { key: 'n', className: 'gp-modal__name' }, path.slice(slash + 1)),
  ]
}
