import { createElement as h, useState } from 'react'
import type { JSX } from 'react'
import type { GitAction } from '../types'
import type { GitKey } from '../locales'
import { ModalFooter, ModalShell } from './shell'

/**
 * Remove a work tree (`git worktree remove`). A `--force` toggle covers the
 * case where the tree has uncommitted changes or untracked files, which git
 * otherwise refuses to delete. The branch itself is kept.
 */
export function RemoveWorktreeModal(props: {
  readonly t: (key: GitKey, params?: Record<string, string | number>) => string
  readonly path: string
  readonly onClose: () => void
  readonly onSubmit: (action: GitAction) => Promise<{ ok: boolean; error?: string }>
}): JSX.Element {
  const [force, setForce] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    const res = await props.onSubmit({ kind: 'worktree-remove', path: props.path, ...(force ? { force: true } : {}) })
    setBusy(false)
    if (res.ok) props.onClose()
    else setError(res.error ?? '')
  }
  return h(ModalShell, {
    title: props.t('modal.removeWorktreeTitle'), onClose: props.onClose, children: [
      h('div', { key: 'm', className: 'gp-modal__subject' }, props.t('modal.removeWorktreeConfirm', { path: props.path })),
      h('label', { key: 'f', className: 'gp-check-row' }, [
        h('input', { key: 'i', type: 'checkbox', checked: force, onChange: () => setForce((v) => !v) }),
        ' ' + props.t('modal.removeWorktreeForce'),
      ]),
      error ? h('div', { key: 'e', className: 'gp-modal__err' }, error) : null,
      h(ModalFooter, {
        key: 'ft', t: props.t, onClose: props.onClose, onConfirm: () => void submit(), busy,
        confirmLabel: props.t('side.removeWorktree'),
      }),
    ],
  })
}
