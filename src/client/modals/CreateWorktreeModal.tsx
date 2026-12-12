import { createElement as h, useState } from 'react'
import type { JSX } from 'react'
import type { GitAction } from '../types'
import type { GitKey } from '../locales'
import { DropSelect } from '../DropSelect'
import { Field, ModalFooter, ModalShell } from './shell'

type Mode = 'new' | 'existing' | 'detach'

/**
 * Create a work tree (`git worktree add`). The path must be absolute (a work
 * tree lives outside the current checkout); the branch mode picks between
 * creating a new branch (`-b`), checking out an existing ref, or a detached
 * HEAD. A `--force` toggle is offered for the overwrite/duplicate cases git
 * otherwise refuses.
 */
export function CreateWorktreeModal(props: {
  readonly t: (key: GitKey, params?: Record<string, string | number>) => string
  readonly onClose: () => void
  readonly onSubmit: (action: GitAction) => Promise<{ ok: boolean; error?: string }>
  /** Pre-fill the start point / new-branch base from a clicked branch. */
  readonly presetRef?: string
}): JSX.Element {
  const preset = props.presetRef ?? ''
  const [path, setPath] = useState('')
  const [mode, setMode] = useState<Mode>(preset !== '' ? 'existing' : 'new')
  const [branch, setBranch] = useState('')          // new branch name (mode 'new')
  const [base, setBase] = useState(preset)           // start point (mode 'new' / 'existing')
  const [force, setForce] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const pathOk = path.trim().startsWith('/') || /^[A-Za-z]:[\\/]/.test(path.trim())
  const valid = pathOk && (
    mode === 'detach' ? true : mode === 'existing' ? true : branch.trim() !== ''
  )

  const submit = async (): Promise<void> => {
    if (!valid) return
    setBusy(true)
    setError(null)
    const action: GitAction = {
      kind: 'worktree-add',
      path: path.trim(),
      ...(force ? { force: true } : {}),
      ...(mode === 'new' ? { newBranch: branch.trim(), ...(base.trim() ? { branch: base.trim() } : {}) } : {}),
      ...(mode === 'existing' && base.trim() ? { branch: base.trim() } : {}),
      ...(mode === 'detach' ? { detach: true } : {}),
    }
    const res = await props.onSubmit(action)
    setBusy(false)
    if (res.ok) props.onClose()
    else setError(res.error ?? '')
  }

  const modeOptions = [
    { value: 'new', label: props.t('modal.worktreeModeNew') },
    { value: 'existing', label: props.t('modal.worktreeModeExisting') },
    { value: 'detach', label: props.t('modal.worktreeModeDetach') },
  ]

  return h(ModalShell, {
    title: props.t('modal.createWorktree'), onClose: props.onClose, children: [
      h(Field, {
        key: 'p', label: props.t('modal.worktreePath'), children:
          h('input', { type: 'text', value: path, placeholder: '/path/to/worktree', onChange: (e: { target: { value: string } }) => setPath(e.target.value) }),
      }),
      h(Field, {
        key: 'm', label: props.t('modal.worktreeMode'), children:
          h(DropSelect, { value: mode, options: modeOptions, onChange: (v: string) => setMode(v as Mode) }),
      }),
      mode === 'new' ? h(Field, {
        key: 'nb', label: props.t('modal.worktreeNewBranchName'), children:
          h('input', { type: 'text', value: branch, placeholder: 'feature/xxx', onChange: (e: { target: { value: string } }) => setBranch(e.target.value) }),
      }) : null,
      mode !== 'detach' ? h(Field, {
        key: 'b', label: props.t('modal.worktreeBase'), children:
          h('input', { type: 'text', value: base, placeholder: 'HEAD', onChange: (e: { target: { value: string } }) => setBase(e.target.value) }),
      }) : null,
      h('label', { key: 'f', className: 'gp-check-row' }, [
        h('input', { key: 'i', type: 'checkbox', checked: force, onChange: () => setForce((v) => !v) }),
        ' ' + props.t('modal.worktreeForce'),
      ]),
      error ? h('div', { key: 'e', className: 'gp-modal__err' }, error) : null,
      h(ModalFooter, { key: 'ft', t: props.t, onClose: props.onClose, onConfirm: () => void submit(), busy, disabled: !valid }),
    ],
  })
}
