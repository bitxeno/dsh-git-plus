/**
 * dsh-git-plus Panel: left Sidebar + right content (Local Changes / All Commits).
 * Views reuse ChangesTab (local) + OverviewTab (commits); FilesTab for non-repo.
 *
 * Two layouts, chosen by the body's own measured width (see NARROW_MIN_PX):
 * wide keeps the sidebar as a resizable in-flow column; narrow — a phone, or a
 * desktop window dragged thin — collapses it behind a permanent icon rail and
 * an overlay drawer, because a 260px column would leave the content unreadable.
 */
import { createElement as h, useEffect, useRef, useState } from 'react'
import type { JSX } from 'react'
import { gitPanelRemoteOf, hasSession, type ClientCtx } from './rpc'
import type { GitPanelRemote } from './rpc'
import { useGitView, controllerFor } from './registry'
import { takeSubTab, subscribeSubTab, type SubTab } from './jump'
import { ChangesTab } from './LocalChangesView'
import { OverviewTab } from './AllCommitsView'
import { FilesTab } from './FilesTab'
import { Sidebar, readSidebarWidth, writeSidebarWidth, type SidebarSelection } from './Sidebar'
import { SidebarRail, type RailGroup } from './SidebarRail'
import { useNarrow } from './narrow'
import { CreateBranchModal } from './modals/CreateBranch'
import { CreateTagModal } from './modals/CreateTag'
import { MergeBranchModal } from './modals/MergeBranch'
import { StashSaveModal } from './modals/StashSave'
import { StashApplyModal } from './modals/StashApply'
import { RenameStashModal } from './modals/RenameStash'
import { FetchModal, PullModal, PushModal } from './modals/RemoteSync'
import { CheckoutModal, ConfirmModal } from './modals/Confirm'
import { CherryPickModal } from './modals/CherryPick'
import { RevertModal } from './modals/Revert'
import { CreatePatchModal } from './modals/CreatePatch'
import { EditRemoteModal } from './modals/EditRemote'
import { ResetBranchModal } from './modals/ResetBranch'
import { DeleteBranchModal } from './modals/DeleteBranch'
import { DeleteTagModal } from './modals/DeleteTag'
import { FilePreviewModal } from './modals/FilePreview'
import { TrackRemoteModal } from './modals/TrackRemote'
import { RenameBranchModal } from './modals/RenameBranch'
import { CreateWorktreeModal } from './modals/CreateWorktreeModal'
import { RemoveWorktreeModal } from './modals/RemoveWorktreeModal'
import type { GitAction, StashEntry, GitWorktree } from './types'
import type { GitKey } from './locales'

interface PanelProps {
  readonly ctx: ClientCtx
  readonly sessionId?: string
  readonly t: (key: GitKey, params?: Record<string, string | number>) => string
}

type ModalState =
  | { kind: 'branch'; startPoint?: string }
  | { kind: 'tag'; ref?: string }
  | { kind: 'merge'; preset?: string }
  | { readonly kind: 'stash'; paths?: readonly string[]; includeUntracked?: boolean }
  | { readonly kind: 'stash-apply'; stash: StashEntry; dropAfter?: boolean }
  | { readonly kind: 'stash-rename'; stash: StashEntry }
  | { kind: 'fetch' }
  | { kind: 'pull' }
  | { kind: 'push'; branch?: string; remote?: string }
  | { kind: 'rename'; oldName: string }
  | { kind: 'checkout'; ref: string; subject: string }
  | { kind: 'reset'; ref: string; shortHash: string; branch: string; subject: string }
  | { kind: 'cherry-pick'; ref: string; shortHash: string; subject: string }
  | { kind: 'revert'; ref: string; shortHash: string; subject: string }
  | { kind: 'create-patch'; ref: string; shortHash: string; subject: string }
  | { kind: 'delete-branch'; name: string; remote: string | null; remoteIsGitHub: boolean; worktree: string | null }
  | { kind: 'delete-tag'; name: string; remotes: readonly string[] }
  | { kind: 'edit-remote'; name: string; url: string }
  | { kind: 'track'; remote: string; localNames: readonly string[] }
  | { kind: 'preview'; path: string }
  | { kind: 'worktree'; presetRef?: string }
  | { kind: 'worktree-remove'; worktree: GitWorktree }
  | { kind: 'confirm'; title: string; message: string; action: GitAction; danger?: boolean }
  | null

function normalizeSubTab(tab: SubTab | 'overview' | 'changes'): SubTab {
  if (tab === 'overview') return 'commits'
  if (tab === 'changes') return 'local'
  return tab
}

/**
 * Body width below which the sidebar collapses to the icon rail + drawer.
 * Measured on the panel, not the viewport: the panel is a nested surface, so a
 * media query would disagree with the space it really has (split views, host
 * sidebars, display scaling). 600px leaves the content pane at ~554px once the
 * 46px rail is out — a phone (390px) always collapses, a 768px tablet does not.
 */
const NARROW_MIN_PX = 600

export function Panel({ ctx, sessionId, t }: PanelProps): JSX.Element {
  const [selection, setSelection] = useState<SidebarSelection | null>(null)
  const [modal, setModal] = useState<ModalState>(null)
  const [sideWidth, setSideWidth] = useState<number>(readSidebarWidth)
  // Drawer state lives in memory only, never localStorage: re-opening the panel
  // on a phone must start collapsed, so a previous "I had it open" never greets
  // the user with a full-screen drawer.
  const [drawerGroup, setDrawerGroup] = useState<RailGroup | null>(null)
  // How many work trees the sidebar last saw (0 hides the rail's Worktrees icon).
  const [worktreeCount, setWorktreeCount] = useState(0)
  const [bodyEl, setBodyEl] = useState<HTMLElement | null>(null)
  const narrow = useNarrow(bodyEl, NARROW_MIN_PX)
  const view = useGitView(sessionId)
  const remote = gitPanelRemoteOf(ctx)
  const filesOnly = view.state === 'error' && view.error.code === 'not-a-git-repo'
  const active: SidebarSelection | null = filesOnly
    ? { view: 'files', refFilter: null }
    : selection !== null ? selection : null
  const visited = useRef<{ sessionId?: string; views: Set<string> }>({ views: new Set() })
  if (visited.current.sessionId !== sessionId) visited.current = { sessionId, views: new Set() }
  if (active !== null) visited.current.views.add(active.view)

  // Leaving narrow mode drops the drawer with it (no orphaned overlay).
  useEffect(() => {
    if (!narrow) setDrawerGroup(null)
  }, [narrow])

  // Esc closes the drawer — the keyboard path a narrow desktop window needs.
  useEffect(() => {
    if (drawerGroup === null) return
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') setDrawerGroup(null) }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey) }
  }, [drawerGroup])

  useEffect(() => {
    if (!hasSession(sessionId)) return
    if (filesOnly) { setSelection(null); return }
    const pending = takeSubTab(sessionId)
    if (pending !== null) {
      const norm = normalizeSubTab(pending as SubTab)
      setSelection((prev) => prev !== null && (prev as SidebarSelection).view === norm ? prev : { view: norm, refFilter: null })
      return
    }
    // Default: dirty/conflicted -> local, else commits.
    if (view.state === 'ready' && selection === null) {
      const s = view.snapshot
      const toLocal = s.dirty || (s.conflictFiles?.length ?? 0) > 0 || s.operation !== null
      setSelection({ view: toLocal ? 'local' : 'commits', refFilter: null })
    }
  }, [sessionId, view, filesOnly, selection])

  useEffect(() => {
    if (!hasSession(sessionId)) return
    return subscribeSubTab(sessionId, (requested) => {
      const norm = normalizeSubTab(requested as SubTab)
      setSelection((prev) => ({ view: norm, refFilter: prev?.refFilter ?? null }))
    })
  }, [sessionId])

  const refreshKey = view.state === 'ready' ? view.snapshot.checkedAt : 0

  const onAction = async (action: GitAction): Promise<{ ok: boolean; error?: string }> => {
    if (!hasSession(sessionId)) return { ok: false, error: t('error.noCwd') }
    const result = await remote.run({ sessionId, action })
    if (result.ok) {
      controllerFor(sessionId).accept(result.snapshot)
      // Conflicted merge still returns ok:true + conflicted flag -> jump to local.
      if ((result as { conflicted?: boolean }).conflicted === true) {
        setSelection({ view: 'local', refFilter: null })
      }
      return { ok: true }
    }
    return { ok: false, error: errorText(result.error.code, result.error.message, t) }
  }

  const onDividerDown = (e: { preventDefault: () => void; clientX: number }): void => {
    e.preventDefault()
    const startX = e.clientX
    const startW = sideWidth
    const move = (ev: MouseEvent): void => {
      const next = Math.min(480, Math.max(200, startW + ev.clientX - startX))
      setSideWidth(next)
    }
    const up = (): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  // Persist width on change (debounced by React batching; cheap localStorage write).
  useEffect(() => { writeSidebarWidth(sideWidth) }, [sideWidth])

  const body = ((): JSX.Element => {
    if (!hasSession(sessionId)) return h('div', { className: 'gp-empty' }, t('error.noCwd'))
    if (view.state === 'no-cwd') return h('div', { className: 'gp-empty' }, t('error.noCwd'))
    if (filesOnly) {
      return h(FilesTab, { key: sessionId, remote, sessionId, t })
    }
    if (view.state === 'error') return h('div', { className: 'gp-empty' }, t('pill.unavailable'))
    if (view.state === 'cold' || view.state === 'loading' || active === null) {
      return h('div', { className: 'gp-empty' }, t('common.loading'))
    }
    const snapshot = view.snapshot
    const showLocal = active.view === 'local'
    const showCommits = active.view === 'commits'
    return h('div', { className: 'gp-plus__main' }, [
      showLocal || visited.current.views.has('local') ? h('div', {
        key: 'local', style: showLocal ? { display: 'contents' } : { display: 'none' },
      }, h('div', { className: 'gp-plus__view' }, [
        snapshot.operation !== null || (snapshot.conflictFiles?.length ?? 0) > 0
          ? h(ConflictBanner, { key: 'cf', remote, sessionId, onAction, t })
          : null,
        h(ChangesTab, { key: `${sessionId}-local`, remote, sessionId, snapshot, narrow, active: showLocal, onAction, t,
          onPreviewFile: (path) => setModal({ kind: 'preview', path }),
          onStashPaths: (paths, includeUntracked) => setModal({ kind: 'stash', paths, includeUntracked }),
          onDiscardPaths: (paths, count) => setModal({
            kind: 'confirm',
            title: t('menu.discardTitle'),
            message: t('menu.discardMessage', { n: String(count) }),
            action: { kind: 'discard', paths: [...paths] },
          }),
        }),
      ])) : null,
      showCommits || visited.current.views.has('commits') ? h('div', {
        key: 'commits', style: showCommits ? { display: 'contents' } : { display: 'none' },
      }, h(OverviewTab, {
        key: `${sessionId}-commits`, remote, sessionId, refreshKey,
        defaultDiffView: snapshot.defaultDiffView, t,
        externalRef: active.refFilter ?? undefined,
        headHash: snapshot.head,
        currentBranch: snapshot.branch,
        onBranchAt: (hash) => setModal({ kind: 'branch', startPoint: hash }),
        onTagAt: (hash) => setModal({ kind: 'tag', ref: hash }),
        onCheckoutAt: (hash, subject) => setModal({ kind: 'checkout', ref: hash, subject }),
        onResetAt: (hash, shortHash, subject) => {
          if (snapshot.branch === null) return
          setModal({ kind: 'reset', ref: hash, shortHash, branch: snapshot.branch, subject })
        },
        onCherryPickAt: (hash, shortHash, subject) => setModal({ kind: 'cherry-pick', ref: hash, shortHash, subject }),
        onRevertAt: (hash, shortHash, subject) => setModal({ kind: 'revert', ref: hash, shortHash, subject }),
        onCreatePatchAt: (hash, shortHash, subject) => setModal({ kind: 'create-patch', ref: hash, shortHash, subject }),
      })) : null,
    ])
  })()

  const sidebar = ((): JSX.Element | null => {
    if (!hasSession(sessionId)) return null
    if (view.state !== 'ready' || active === null) return null
    return h(Sidebar, {
      remote, sessionId, snapshot: view.snapshot,
      selection: { view: active.view === 'files' ? 'local' : active.view, refFilter: active.refFilter },
      onSelect: (sel) => setSelection(sel),
      onAction,       onOpenModal: (kind, preset, localNames) => {
        if (kind === 'branch') setModal({ kind: 'branch', ...(preset !== undefined ? { startPoint: preset } : {}) })
        else if (kind === 'tag') setModal({ kind: 'tag', ...(preset !== undefined ? { ref: preset } : {}) })
        else if (kind === 'merge') setModal({ kind: 'merge', preset })
        else if (kind === 'track') setModal({ kind: 'track', remote: preset ?? '', localNames: [...(localNames ?? [])] })
        else if (kind === 'fetch' || kind === 'pull' || kind === 'push') setModal({ kind })
        else setModal({ kind: 'stash' })
      },
      onCheckoutRef: (ref, subject) => setModal({ kind: 'checkout', ref, subject }),
      onPushBranch: (branch, remote) => setModal({ kind: 'push', branch, remote }),
      onPushTag: (tag, remote) => setModal({
        kind: 'confirm',
        title: t('modal.pushTagTitle'),
        message: t('modal.pushTagConfirm', { tag, remote }),
        action: { kind: 'push', remote, branch: tag, tag },
        danger: false,
      }),
      onRenameBranch: (oldName) => setModal({ kind: 'rename', oldName }),
      onApplyStash: (stash) => setModal({ kind: 'stash-apply', stash }),
      onRenameStash: (stash) => setModal({ kind: 'stash-rename', stash }),
      onDropStash: (stash) => setModal({
        kind: 'confirm',
        title: t('modal.stashDropTitle'),
        message: t('modal.stashDropConfirm', { name: stash.message }),
        action: { kind: 'stash-drop', index: stash.index },
        danger: true,
      }),
      onEditRemote: (remote, url) => setModal({ kind: 'edit-remote', name: remote, url }),
      onNewWorktree: (presetRef) => setModal({ kind: 'worktree', ...(presetRef !== undefined ? { presetRef } : {}) }),
      onRemoveWorktree: (worktree) => setModal({ kind: 'worktree-remove', worktree }),
      onPruneWorktrees: () => void onAction({ kind: 'worktree-prune' }),
      onRevealWorktree: (path) => void onAction({ kind: 'worktree-reveal', path }),
      onWorktreesLoaded: setWorktreeCount,
      onDeleteRef: (kind, name, opts) => {
        if (kind === 'branch') {
          setModal({
            kind: 'delete-branch', name,
            remote: opts?.remote ?? null,
            remoteIsGitHub: opts?.remoteIsGitHub ?? false,
            worktree: opts?.worktree ?? null,
          })
          return
        }
        if (kind === 'remote-branch') {
          const slash = name.indexOf('/')
          const remote = slash > 0 ? name.slice(0, slash) : ''
          const branch = slash > 0 ? name.slice(slash + 1) : ''
          if (remote === '' || branch === '') return
          setModal({
            kind: 'confirm',
            title: t('modal.deleteRemoteBranchTitle'),
            message: t('modal.deleteRemoteBranchConfirm', { remote, branch }),
            action: { kind: 'delete-remote-branch', remote, branch },
          })
          return
        }
        setModal({ kind: 'delete-tag', name, remotes: opts?.remotes ?? [] })
      },
      ...(narrow ? {
        mode: 'drawer' as const,
        onClose: () => setDrawerGroup(null),
        revealGroup: drawerGroup,
      } : {}),
      t,
    })
  })()

  const changeCount = view.state === 'ready'
    ? view.snapshot.staged + view.snapshot.modified + view.snapshot.untracked
    : 0
  const rail = ((): JSX.Element | null => {
    if (!narrow || !hasSession(sessionId)) return null
    if (view.state !== 'ready' || active === null) return null
    return h(SidebarRail, {
      view: active.view === 'local' ? 'local' : 'commits',
      changeCount,
      worktreeCount,
      openGroup: drawerGroup,
      onSelectView: (v) => setSelection({ view: v, refFilter: active?.refFilter ?? null }),
      onOpenGroup: (g) => setDrawerGroup(g),
      onToggleDrawer: () => setDrawerGroup((prev) => prev === null ? 'branches' : null),
      t,
    })
  })()

  return h('div', { className: 'gp-panel gp-plus', 'data-conversation-composer-overlay': '' }, [
    h('div', {
      key: 'body',
      className: `gp-plus__body${narrow ? ' gp-plus__body--narrow' : ''}`,
      ref: setBodyEl,
    }, [
      // Narrow: the rail is permanent, the sidebar becomes an overlay drawer,
      // and the width drag is gone (there is no column left to resize). The
      // drawer stays mounted while collapsed — translated off, not unmounted —
      // so it keeps its tree/scroll state and can animate on the way in.
      rail,
      narrow
        ? (sidebar !== null ? h('div', {
          key: 'drawer',
          className: `gp-plus__drawer${drawerGroup !== null ? ' gp-plus__drawer--open' : ''}`,
          'aria-hidden': drawerGroup === null,
        }, sidebar) : null)
        : sidebar !== null ? h('div', { key: 'side', className: 'gp-plus__side', style: { flex: `0 0 ${sideWidth}px` } }, sidebar) : null,
      narrow ? null : sidebar !== null ? h('div', {
        key: 'div', className: 'gp-resizer',
        onMouseDown: onDividerDown as unknown as () => void,
      }) : null,
      h('div', { key: 'content', className: 'gp-plus__content' }, body),
      narrow && sidebar !== null
        ? h('div', {
          key: 'backdrop',
          className: `gp-plus__backdrop${drawerGroup !== null ? ' gp-plus__backdrop--on' : ''}`,
          onClick: () => setDrawerGroup(null),
        })
        : null,
    ]),
    modal !== null ? h('div', { key: 'modal' }, renderModal(modal, { remote, sessionId: sessionId ?? '', onAction, onClose: () => setModal(null), t })) : null,
  ])
}

interface ModalCtx {
  readonly remote: GitPanelRemote
  readonly sessionId: string
  readonly onAction: (a: GitAction) => Promise<{ ok: boolean; error?: string }>
  readonly onClose: () => void
  readonly t: (key: GitKey) => string
}

function renderModal(modal: NonNullable<ModalState>, ctx: ModalCtx): JSX.Element {
  if (modal.kind === 'branch') return h(CreateBranchModal, { t: ctx.t, onClose: ctx.onClose, onSubmit: ctx.onAction, ...(modal.startPoint !== undefined ? { startPoint: modal.startPoint } : {}) })
  if (modal.kind === 'tag') return h(CreateTagModal, { t: ctx.t, onClose: ctx.onClose, onSubmit: ctx.onAction, ...(modal.ref !== undefined ? { initialRef: modal.ref } : {}) })
  if (modal.kind === 'delete-tag') return h(DeleteTagModal, { t: ctx.t, tagName: modal.name, remotes: modal.remotes, onClose: ctx.onClose, onSubmit: ctx.onAction })
  if (modal.kind === 'stash') return h(StashSaveModal, {
    t: ctx.t, onClose: ctx.onClose, onSubmit: ctx.onAction,
    ...(modal.paths !== undefined ? { paths: modal.paths } : {}),
    ...(modal.includeUntracked === true ? { defaultUntracked: true } : {}),
  })
  if (modal.kind === 'stash-apply') return h(StashApplyModal, {
    t: ctx.t, stash: modal.stash, onClose: ctx.onClose, onSubmit: ctx.onAction,
    ...(modal.dropAfter === true ? { dropAfter: true } : {}),
  })
  if (modal.kind === 'stash-rename') return h(RenameStashModal, {
    t: ctx.t, stash: modal.stash, onClose: ctx.onClose, onSubmit: ctx.onAction,
  })
  if (modal.kind === 'fetch') return h(FetchModal, { remote: ctx.remote, sessionId: ctx.sessionId, t: ctx.t, onClose: ctx.onClose, onSubmit: ctx.onAction })
  if (modal.kind === 'pull') return h(PullModal, { remote: ctx.remote, sessionId: ctx.sessionId, t: ctx.t, onClose: ctx.onClose, onSubmit: ctx.onAction })
  if (modal.kind === 'push') return h(PushModal, {
    remote: ctx.remote, sessionId: ctx.sessionId, t: ctx.t, onClose: ctx.onClose, onSubmit: ctx.onAction,
    ...(modal.branch !== undefined ? { initialBranch: modal.branch } : {}),
    ...(modal.remote !== undefined ? { initialRemote: modal.remote } : {}),
  })
  if (modal.kind === 'checkout') return h(CheckoutModal, { t: ctx.t, refName: modal.ref, subject: modal.subject, onClose: ctx.onClose, onSubmit: ctx.onAction })
  if (modal.kind === 'reset') return h(ResetBranchModal, { t: ctx.t, branch: modal.branch, refName: modal.ref, shortHash: modal.shortHash, subject: modal.subject, onClose: ctx.onClose, onSubmit: ctx.onAction })
  if (modal.kind === 'cherry-pick') return h(CherryPickModal, { t: ctx.t, refName: modal.ref, shortHash: modal.shortHash, subject: modal.subject, onClose: ctx.onClose, onSubmit: ctx.onAction })
  if (modal.kind === 'revert') return h(RevertModal, { t: ctx.t, remote: ctx.remote, sessionId: ctx.sessionId, refName: modal.ref, shortHash: modal.shortHash, subject: modal.subject, onClose: ctx.onClose, onSubmit: ctx.onAction })
  if (modal.kind === 'create-patch') return h(CreatePatchModal, { t: ctx.t, remote: ctx.remote, sessionId: ctx.sessionId, refName: modal.ref, shortHash: modal.shortHash, subject: modal.subject, onClose: ctx.onClose })
  if (modal.kind === 'delete-branch') return h(DeleteBranchModal, { t: ctx.t, branchName: modal.name, remote: modal.remote, remoteIsGitHub: modal.remoteIsGitHub, worktree: modal.worktree, onClose: ctx.onClose, onSubmit: ctx.onAction })
  if (modal.kind === 'track') {
    const segs = modal.remote.split('/')
    return h(TrackRemoteModal, {
      t: ctx.t, remoteName: modal.remote,
      defaultLocalName: segs.length > 1 ? segs.slice(1).join('/') : modal.remote,
      localNames: modal.localNames, onClose: ctx.onClose, onSubmit: ctx.onAction,
    })
  }
  if (modal.kind === 'preview') return h(FilePreviewModal, { remote: ctx.remote, sessionId: ctx.sessionId, path: modal.path, t: ctx.t, onClose: ctx.onClose, onSubmit: ctx.onAction })
  if (modal.kind === 'rename') return h(RenameBranchModal, { t: ctx.t, oldName: modal.oldName, onClose: ctx.onClose, onSubmit: ctx.onAction })
  if (modal.kind === 'edit-remote') return h(EditRemoteModal, { remote: ctx.remote, sessionId: ctx.sessionId, t: ctx.t, remoteName: modal.name, remoteUrl: modal.url, onClose: ctx.onClose, onSubmit: ctx.onAction })
  if (modal.kind === 'worktree') return h(CreateWorktreeModal, { t: ctx.t, onClose: ctx.onClose, onSubmit: ctx.onAction, ...(modal.presetRef !== undefined ? { presetRef: modal.presetRef } : {}) })
  if (modal.kind === 'worktree-remove') return h(RemoveWorktreeModal, { t: ctx.t, path: modal.worktree.path, onClose: ctx.onClose, onSubmit: ctx.onAction })
  if (modal.kind === 'confirm') return h(ConfirmModal, { t: ctx.t, title: modal.title, message: modal.message, action: modal.action, danger: modal.danger ?? true, onClose: ctx.onClose, onSubmit: ctx.onAction })
  return h(MergeBranchModal, { t: ctx.t, preset: modal.preset, onClose: ctx.onClose, onSubmit: ctx.onAction })
}

function ConflictBanner(props: {
  readonly remote: GitPanelRemote
  readonly sessionId: string
  readonly onAction: (a: GitAction) => Promise<{ ok: boolean; error?: string }>
  readonly t: (key: GitKey) => string
}): JSX.Element {
  const view = useGitView(props.sessionId)
  if (view.state !== 'ready') return h('div', {})
  const snap = view.snapshot
  const files = snap.conflictFiles ?? []
  const [busy, setBusy] = useState(false)
  const run = async (a: GitAction): Promise<void> => {
    setBusy(true)
    try { await props.onAction(a) } finally { setBusy(false) }
  }
  return h('div', { className: 'gp-conflict' }, [
    h('div', { key: 'h', className: 'gp-conflict__head' }, `${props.t('conflict.title')} (${files.length})`),
    h('div', { key: 'd', className: 'gp-conflict__desc' }, props.t('conflict.desc')),
    h('div', { key: 'f', className: 'gp-conflict__files' },
      files.map((f) => h('div', { key: f, className: 'gp-conflict__file' }, `U ${f}`))),
    h('div', { key: 'ops', className: 'gp-conflict__ops' }, [
      h('button', { key: 'c', type: 'button', className: 'gp-btn gp-btn--primary', disabled: busy, onClick: () => void run({ kind: 'merge-continue' }) }, props.t('conflict.continue')),
      h('button', { key: 'a', type: 'button', className: 'gp-btn gp-btn--secondary', disabled: busy, onClick: () => void run({ kind: 'merge-abort' }) }, props.t('conflict.abort')),
    ]),
  ])
}

function errorText(code: string, message: string | undefined, t: (key: GitKey) => string): string {
  switch (code) {
    case 'empty-message': return t('error.emptyMessage')
    case 'not-a-git-repo': return t('error.notARepo')
    case 'cwd-unavailable': return t('error.noCwd')
    case 'local-changes-block': return t('error.localChangesBlock')
    case 'no-remote': return t('error.noRemote')
    case 'timeout': return t('error.timeout')
    default: return message ?? t('error.generic')
  }
}
