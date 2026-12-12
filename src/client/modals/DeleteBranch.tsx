import { createElement as h, useState } from 'react'
import type { JSX } from 'react'
import type { GitAction } from '../types'
import type { GitKey } from '../locales'
import { ModalFooter, ModalShell } from './shell'
import { BranchIcon, GitHubIcon, WorktreeIcon } from '../icons'

/**
 * Delete-branch confirmation (GitHub Desktop style, our dialog metrics):
 * branch ref row plus, when the branch exists on a remote, a checkbox to
 * also delete it there (`git push <remote> --delete`), and when the branch is
 * checked out in another work tree, a checkbox to remove that work tree too
 * (a branch live in a work tree cannot be deleted until it is gone). Local-only
 * branches skip the remote checkbox entirely. When the branch is not fully
 * merged, `git branch -d` refuses and the dialog offers a force delete (`-D`).
 */
export function DeleteBranchModal(props: {
  readonly t: (key: GitKey, params?: Record<string, string | number>) => string
  readonly branchName: string
  /** Remote to also delete from (`origin`), or null for local-only branches. */
  readonly remote: string | null
  readonly remoteIsGitHub: boolean
  /** Absolute path of the work tree holding this branch, or null. */
  readonly worktree: string | null
  readonly onClose: () => void
  readonly onSubmit: (action: GitAction) => Promise<{ ok: boolean; error?: string }>
}): JSX.Element {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [alsoRemote, setAlsoRemote] = useState(false)
  // Deleting the branch requires removing its work tree, so the box starts
  // ticked; unticking it leaves the dialog unable to proceed (git would refuse)
  // and the hint says so.
  const [alsoWorktree, setAlsoWorktree] = useState(props.worktree !== null)
  // Set when the host reports the branch is unmerged, or that its work tree
  // still has local changes: the footer confirm turns into a force delete
  // (`-D` plus `worktree remove --force`), keeping the other choices intact.
  const [needForce, setNeedForce] = useState(false)
  const submit = async (force: boolean): Promise<void> => {
    setBusy(true)
    setError(null)
    const res = await props.onSubmit({
      kind: 'delete-branch', name: props.branchName,
      ...(force ? { force: true } : {}),
      ...(alsoRemote && props.remote !== null ? { remote: props.remote } : {}),
      ...(alsoWorktree && props.worktree !== null ? { worktree: props.worktree } : {}),
    })
    setBusy(false)
    if (res.ok) props.onClose()
    else {
      setError(res.error ?? '')
      if (!force && /not fully merged|contains modified or untracked files/i.test(res.error ?? '')) setNeedForce(true)
    }
  }
  // git refuses to delete a branch that is still checked out in a work tree.
  const blockedByWorktree = props.worktree !== null && !alsoWorktree
  return h(ModalShell, {
    title: props.t('modal.deleteBranchTitle'), onClose: props.onClose, children: [
      h('div', { key: 'd', className: 'gp-delbranch__desc' }, props.t('modal.deleteBranchDesc')),
      h('div', { key: 'b', className: 'gp-delbranch' }, [
        h('span', { key: 'i', className: 'gp-delbranch__icon' }, h(BranchIcon, { size: 13 })),
        h('span', { key: 'n', className: 'gp-delbranch__name' }, props.branchName),
      ]),
      props.remote !== null ? h('label', { key: 'r', className: 'gp-check-row' }, [
        h('input', { key: 'c', type: 'checkbox', checked: alsoRemote, onChange: () => setAlsoRemote((v) => !v) }),
        h('span', { key: 't' }, props.t('modal.deleteRemoteToo')),
        h('span', { key: 'i', className: 'gp-delbranch__icon' }, props.remoteIsGitHub ? h(GitHubIcon, { size: 13 }) : h(BranchIcon, { size: 13 })),
        h('span', { key: 'n', className: 'gp-delbranch__name' }, `${props.remote}/${props.branchName}`),
      ]) : null,
      props.worktree !== null ? h('label', { key: 'w', className: 'gp-check-row' }, [
        h('input', { key: 'c', type: 'checkbox', checked: alsoWorktree, onChange: () => setAlsoWorktree((v) => !v) }),
        h('span', { key: 't' }, props.t('modal.deleteWorktreeToo')),
        h('span', { key: 'i', className: 'gp-delbranch__icon' }, h(WorktreeIcon, { size: 13 })),
        h('span', { key: 'n', className: 'gp-delbranch__name' }, basename(props.worktree)),
      ]) : null,
      props.worktree !== null ? h('div', { key: 'wh', className: 'gp-delbranch__hint' }, props.t('modal.deleteWorktreeHint', { path: props.worktree })) : null,
      error ? h('div', { key: 'e', className: 'gp-modal__err' }, error) : null,
      h(ModalFooter, {
        key: 'f', t: props.t, onClose: props.onClose, onConfirm: () => void submit(needForce), busy,
        disabled: blockedByWorktree,
        confirmLabel: props.t(needForce ? 'modal.forceDelete' : 'side.delete'),
      }),
    ],
  })
}

/** Last path segment, tolerant of both `/` and `\\` separators. */
function basename(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '')
  const idx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  return idx >= 0 ? trimmed.slice(idx + 1) : trimmed
}
