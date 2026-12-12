/**
 * dsh-git-plus sidebar: top nav (Local Changes / All Commits), a fetch/pull/
 * push sync toolbar, and collapsible groups (Branches / Remotes / Tags /
 * Stashes). The local default branch pins to the top of Branches; slash-separated
 * names fold into collapsible folders, and Remotes groups by remote name with
 * a per-endpoint icon (GitHub mark vs branch glyph) and keeps the remote's
 * default branch first inside its own folder. Clicking a branch/tag filters All
 * Commits; row actions live in a right-click menu; double-click a branch to
 * check it out, double-click a tag to confirm-checkout its code.
 *
 * Two layouts: an in-flow column (wide) and an overlay drawer (narrow, phone),
 * selected by `mode`. The drawer adds a header with a collapse control and
 * takes `onClose` for the selections that must dismiss it.
 */
import { createElement as h, useEffect, useMemo, useRef, useState } from 'react'
import type { JSX } from 'react'
import { queryAs, type GitPanelRemote } from './rpc'
import type { GitAction, GitBranch, GitSnapshot, GitWorktree, StashEntry } from './types'
import type { GitKey } from './locales'
import type { SubTab } from './jump'
import { BranchIcon, ChevronIcon, CommitIcon, FetchIcon, FolderIcon, GitHubIcon, MoreIcon, PanelLeftIcon, PullIcon, PushIcon, RefreshIcon, StashIcon, TagIcon, WorktreeIcon } from './icons'
import { ContextMenu, copyText, menuAnchorAt, type MenuItem } from './ContextMenu'
import { Tip } from './Tip'
import { isGitHubRemote } from './avatar'
import { buildBranchFolderTree, expandGroup, splitDefaultBranch, type BranchTreeNode } from './branch-groups'
import type { RailGroup } from './SidebarRail'

export interface SidebarSelection {
  readonly view: SubTab
  readonly refFilter: string | null
}

interface SidebarProps {
  readonly remote: GitPanelRemote
  readonly sessionId: string
  readonly snapshot: GitSnapshot
  readonly selection: SidebarSelection
  readonly onSelect: (sel: SidebarSelection) => void
  readonly onAction: (action: GitAction) => Promise<{ ok: boolean; error?: string }>
  readonly onOpenModal: (modal: 'branch' | 'tag' | 'merge' | 'stash' | 'fetch' | 'pull' | 'push' | 'track', preset?: string, localNames?: readonly string[]) => void
  readonly onCheckoutRef: (ref: string, subject: string) => void
  readonly onDeleteRef: (kind: 'branch' | 'tag' | 'remote-branch', name: string, opts?: { readonly remote?: string | null; readonly remoteIsGitHub?: boolean; readonly remotes?: readonly string[]; readonly worktree?: string | null }) => void
  readonly onEditRemote: (remote: string, url: string) => void
  readonly onPushBranch: (branch: string, remote: string) => void
  readonly onPushTag: (tag: string, remote: string) => void
  readonly onRenameBranch: (oldName: string) => void
  readonly onApplyStash: (stash: StashEntry) => void
  readonly onRenameStash: (stash: StashEntry) => void
  readonly onDropStash: (stash: StashEntry) => void
  readonly onNewWorktree: (presetRef?: string) => void
  readonly onRemoveWorktree: (wt: GitWorktree) => void
  readonly onPruneWorktrees: () => void
  readonly onRevealWorktree: (path: string) => void
  /** Reports how many work trees exist, so the narrow-mode rail can show its
   * Worktrees icon only when a linked work tree is present. */
  readonly onWorktreesLoaded?: (count: number) => void
  readonly t: (key: GitKey, params?: Record<string, string | number>) => string
  /** 'column' = in-flow resizable column (wide); 'drawer' = overlay (narrow). */
  readonly mode?: 'column' | 'drawer'
  /** Drawer mode: dismiss the overlay. Column mode never calls it. */
  readonly onClose?: () => void
  /** Drawer mode: the group the rail asked for — expanded and scrolled to. */
  readonly revealGroup?: RailGroup | null
}

interface BranchTree {
  current: string | null
  defaultBranch: string | null
  local: readonly GitBranch[]
  remote: readonly GitBranch[]
  /** Configured remote names (`git remote`), for push targets. */
  remotes: readonly string[]
  /** Fetch URL per remote (`git remote -v`), for per-remote icons. */
  remoteUrls: Record<string, string>
  tags: readonly GitBranch[]
  stashes: readonly StashEntry[]
  worktrees: readonly GitWorktree[]
}

const CLOSED_KEY = 'gp.plus.sidebar.closed'
const FOLDER_OPEN_KEY = 'gp.plus.sidebar.folders.open'
/** Previous closed-set key (default-expanded); kept for one-time cleanup. */
const FOLDER_CLOSED_KEY_LEGACY = 'gp.plus.sidebar.folders.closed'
const WIDTH_KEY = 'gp.plus.sidebar.width'

/** Groups collapsed on first open; Branches stays expanded. */
const DEFAULT_CLOSED = ['tags', 'stashes', 'remotes']

function readClosed(): Set<string> {
  try {
    const raw = localStorage.getItem(CLOSED_KEY)
    if (!raw) return new Set(DEFAULT_CLOSED)
    return new Set(JSON.parse(raw) as string[])
  } catch {
    return new Set(DEFAULT_CLOSED)
  }
}

function readFolderOpen(): Set<string> {
  try {
    const raw = localStorage.getItem(FOLDER_OPEN_KEY)
    if (!raw) return new Set()
    return new Set(JSON.parse(raw) as string[])
  } catch {
    return new Set()
  }
}

type RowMenu =
  | { readonly x: number; readonly y: number; readonly kind: 'branch'; readonly name: string; readonly current: boolean }
  | { readonly x: number; readonly y: number; readonly kind: 'remote'; readonly name: string }
  | { readonly x: number; readonly y: number; readonly kind: 'remote-folder'; readonly name: string }
  | { readonly x: number; readonly y: number; readonly kind: 'tag'; readonly name: string }
  | { readonly x: number; readonly y: number; readonly kind: 'stash'; readonly stash: StashEntry }
  | { readonly x: number; readonly y: number; readonly kind: 'stash-create' }
  | { readonly x: number; readonly y: number; readonly kind: 'worktree'; readonly worktree: GitWorktree }
  | { readonly x: number; readonly y: number; readonly kind: 'worktree-create' }

export function Sidebar(props: SidebarProps): JSX.Element {
  const { remote, sessionId, snapshot, selection, onAction, t } = props
  const drawer = props.mode === 'drawer'
  const onClose = props.onClose
  const revealGroup = props.revealGroup ?? null
  const [tree, setTree] = useState<BranchTree | null>(null)
  const [error, setError] = useState(false)
  const [closed, setClosed] = useState<ReadonlySet<string>>(readClosed)
  // Branch folders default to collapsed; only explicitly expanded paths are
  // stored. (Legacy `folders.closed` defaulted to expanded and is ignored.)
  const [folderOpen, setFolderOpen] = useState<ReadonlySet<string>>(readFolderOpen)
  const [menu, setMenu] = useState<RowMenu | null>(null)
  // Result of the last in-place row action (checkout, stash apply/pop/drop,
  // prune, reveal). A row action has no dialog to show an error in, so a
  // failure must surface here or the click looks like a no-op.
  const [actionError, setActionError] = useState<string | null>(null)
  // Manual list refresh (branches/tags/stashes re-query; picks up external
  // branch deletes without waiting for the next snapshot poll).
  const [reloadSeq, setReloadSeq] = useState(0)
  const refreshKey = snapshot.checkedAt
  // Group-head elements, keyed by group, so a rail tap can scroll the drawer to
  // the group it just expanded.
  const headRefs = useRef(new Map<string, HTMLDivElement>())
  const bodyRef = useRef<HTMLDivElement | null>(null)

  // A rail tap means "show me this group": expand it and scroll it to the top
  // of the drawer's list. Keyed on the group, so a re-render with the same
  // target never re-scrolls under the user's finger.
  useEffect(() => {
    if (!drawer || revealGroup === null) return
    setClosed((prev) => {
      const next = expandGroup(prev, revealGroup)
      if (next === null) return prev
      try { localStorage.setItem(CLOSED_KEY, JSON.stringify(next)) } catch { /* ignore */ }
      return new Set(next)
    })
    const head = headRefs.current.get(revealGroup)
    const body = bodyRef.current
    if (head === undefined || body === null) return
    // Rect deltas, not offsetTop: the head's offsetParent is the (absolutely
    // positioned) drawer, so offsetTop would include the header/nav/toolbar
    // heights that .gp-side__body's scrollTop does not.
    const delta = head.getBoundingClientRect().top - body.getBoundingClientRect().top
    body.scrollTop += delta - 8
  }, [drawer, revealGroup])

  useEffect(() => {
    let alive = true
    void (async () => {
      const [bRes, tRes, sRes, wRes] = await Promise.all([
        remote.query({ sessionId, query: { kind: 'branches' } }),
        remote.query({ sessionId, query: { kind: 'tags' } }),
        remote.query({ sessionId, query: { kind: 'stash-list' } }),
        remote.query({ sessionId, query: { kind: 'worktree-list' } }),
      ])
      if (!alive) return
      const b = queryAs(bRes, 'branches')
      if (b === null) { setError(true); return }
      const tg = queryAs(tRes, 'tags')
      const st = queryAs(sRes, 'stash-list')
      const wt = queryAs(wRes, 'worktree-list')
      setError(false)
      setTree({
        current: b.current,
        defaultBranch: b.defaultBranch ?? null,
        local: b.local,
        remote: b.remote,
        remotes: b.remotes ?? [...new Set(b.remote.map((r) => r.name.split('/')[0] ?? ''))].filter((r) => r !== ''),
        remoteUrls: b.remoteUrls ?? {},
        tags: tg?.tags ?? [],
        stashes: st?.stashes ?? [],
        worktrees: wt?.worktrees ?? [],
      })
    })()
    return () => { alive = false }
  }, [remote, sessionId, refreshKey, reloadSeq])

  const toggleClosed = (key: string): void => {
    setClosed((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      try { localStorage.setItem(CLOSED_KEY, JSON.stringify([...next])) } catch { /* ignore */ }
      return next
    })
  }

  /** Keep (or drop) a group head element so a rail tap can scroll to it. */
  const registerHead = (group: string, el: HTMLDivElement | null): void => {
    if (el === null) headRefs.current.delete(group)
    else headRefs.current.set(group, el)
  }

  const toggleFolder = (path: string): void => {
    setFolderOpen((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      try {
        localStorage.setItem(FOLDER_OPEN_KEY, JSON.stringify([...next]))
        localStorage.removeItem(FOLDER_CLOSED_KEY_LEGACY)
      } catch { /* ignore */ }
      return next
    })
  }

  const local = useMemo(() => tree?.local ?? [], [tree])
  const tags = useMemo(() => tree?.tags ?? [], [tree])
  const stashes = useMemo(() => tree?.stashes ?? [], [tree])
  // Default branch pins to the top; `/`-separated names fold into folders.
  const { pinnedDefault, branchNodes } = useMemo(() => {
    const { pinned, rest } = splitDefaultBranch(local, tree?.defaultBranch ?? null)
    return { pinnedDefault: pinned, branchNodes: buildBranchFolderTree(rest) }
  }, [local, tree])

  // Drawer mode: every action that leaves the sidebar — a view switch, a ref
  // filter, a dialog — dismisses the overlay, because the result happens in the
  // content pane the drawer was covering. Toggling a group or refreshing does
  // not, since those stay inside the sidebar. Wrapping the props (rather than
  // guarding each call site) keeps the whole list drawer-aware at one point.
  const close = (): void => { if (drawer) onClose?.() }
  const onSelect: SidebarProps['onSelect'] = (sel) => {
    // Drawer mode: only a ref filter dismisses. The view nav inside the drawer
    // is a plain in-sidebar control (it has no rail equivalent), so it must not
    // behave differently from a group toggle.
    if (drawer && sel.refFilter !== null) close()
    props.onSelect(sel)
  }
  const onOpenModal: SidebarProps['onOpenModal'] = (kind, preset, localNames) => {
    close()
    props.onOpenModal(kind, preset, localNames)
  }
  const onCheckoutRef: SidebarProps['onCheckoutRef'] = (ref, subject) => { close(); props.onCheckoutRef(ref, subject) }
  const onDeleteRef: SidebarProps['onDeleteRef'] = (kind, name, opts) => { close(); props.onDeleteRef(kind, name, opts) }
  const onEditRemote: SidebarProps['onEditRemote'] = (name, url) => { close(); props.onEditRemote(name, url) }
  const onPushBranch: SidebarProps['onPushBranch'] = (branch, remote) => { close(); props.onPushBranch(branch, remote) }
  const onPushTag: SidebarProps['onPushTag'] = (tag, remote) => { close(); props.onPushTag(tag, remote) }
  const onRenameBranch: SidebarProps['onRenameBranch'] = (oldName) => { close(); props.onRenameBranch(oldName) }
  const onApplyStash: SidebarProps['onApplyStash'] = (stash) => { close(); props.onApplyStash(stash) }
  const onRenameStash: SidebarProps['onRenameStash'] = (stash) => { close(); props.onRenameStash(stash) }
  const onDropStash: SidebarProps['onDropStash'] = (stash) => { close(); props.onDropStash(stash) }
  // Worktree handlers: dialogs/actions dismiss the drawer like the others.
  const onNewWorktree: SidebarProps['onNewWorktree'] = (presetRef) => { close(); props.onNewWorktree(presetRef) }
  const onRemoveWorktree: SidebarProps['onRemoveWorktree'] = (wt) => { close(); props.onRemoveWorktree(wt) }
  const onPruneWorktrees: SidebarProps['onPruneWorktrees'] = () => { close(); props.onPruneWorktrees() }
  const onRevealWorktree: SidebarProps['onRevealWorktree'] = (path) => { close(); props.onRevealWorktree(path) }
  // A direct action (checkout, stash apply/pop/drop) runs in place with no
  // dialog, so the drawer has to close for those too. Its failure has nowhere
  // else to go, so it lands in `actionError` (the group area shows it) instead
  // of being dropped on the floor.
  const run = async (action: GitAction): Promise<void> => {
    close()
    setActionError(null)
    const res = await onAction(action)
    if (!res.ok) setActionError(res.error ?? t('error.generic'))
  }

  const pushRemote = (tree?.remotes.includes('origin') ?? false) ? 'origin' : tree?.remotes[0]

  // A branch another work tree has checked out cannot be checked out again —
  // git refuses it ("already used by worktree at ..."). Block it up front and
  // name the tree, rather than firing a command that must fail.
  const checkoutBlockedBy = (name: string): string | null =>
    local.find((b) => b.name === name)?.checkedOutAt ?? null

  const branchRowCbsFor = (name: string): BranchRowCbs => ({
    onSelect,
    onCheckout: () => {
      // A branch another work tree has checked out can't be checked out here
      // (git refuses it). Double-clicking it opens that work tree's directory
      // instead — the place where the branch is actually live — rather than
      // reporting an error the user can do nothing about from this row.
      const at = checkoutBlockedBy(name)
      if (at !== null) { onRevealWorktree(at); return }
      void run({ kind: 'branch-checkout', name })
    },
    onMenu: (x, y) => setMenu({ x, y, kind: 'branch', name, current: name === tree?.current }),
    t,
  })

  // Remote counterpart for the delete dialog's "also delete remote" checkbox:
  // the configured upstream's remote when it is still known, else the push
  // target when the branch is backed by some remote. Null for local-only.
  const deleteRemoteFor = (name: string): { remote: string; remoteIsGitHub: boolean } | null => {
    const known = tree?.remotes ?? []
    const branch = local.find((b) => b.name === name)
    const upSeg = branch?.upstream?.split('/') ?? []
    const upRemote = upSeg.length > 1 && known.includes(upSeg[0]!) ? upSeg[0]! : null
    const remote = upRemote ?? (branch?.onRemote === true && pushRemote !== undefined ? pushRemote : null)
    if (remote === null) return null
    return { remote, remoteIsGitHub: isGitHubRemote(tree?.remoteUrls[remote] ?? '') }
  }

  const changeCount = snapshot.staged + snapshot.modified + snapshot.untracked
  // Detached HEAD: surface a HEAD pseudo-entry above the branches (like the
  // reference layout); clicking it filters history to HEAD, clicking again
  // clears back to all commits.
  const headActive = selection.view === 'commits' && selection.refFilter === 'HEAD'
  const headRows = snapshot.branch === null && snapshot.head !== null
    ? [h('div', {
      key: 'head-row',
      className: `gp-branch-row${headActive ? ' gp-branch-row--active' : ''}`,
      title: snapshot.head,
      onClick: () => onSelect({ view: 'commits', refFilter: headActive ? null : 'HEAD' }),
    }, [
      h('span', { key: 'i', className: 'gp-row-icon' }, h(CommitIcon, { size: 13 })),
      h('span', { key: 'n', className: 'gp-tree-name', style: { fontWeight: 700 } }, 'HEAD'),
      h('span', { key: 'h', className: 'gp-branch-row__track' }, snapshot.head),
    ])]
    : []
  const pinnedRows = pinnedDefault !== null
    ? [renderBranchRow(pinnedDefault, tree?.current ?? null, selection, branchRowCbsFor(pinnedDefault.name), {
      displayName: pinnedDefault.name,
      depth: 0,
      isDefault: true,
    })]
    : []
  const groupedRows = renderBranchNodes(branchNodes, {
    current: tree?.current ?? null,
    selection,
    folderOpen,
    onToggleFolder: toggleFolder,
    cbsFor: branchRowCbsFor,
  })
  const branchRows = [...headRows, ...pinnedRows, ...groupedRows]
  const tagRows = tags.map((b) => renderTagRow(b, selection.view === 'commits' && selection.refFilter === b.name, {
    onSelect,
    onCheckout: () => onCheckoutRef(b.name, ''),
    onMenu: (x, y) => setMenu({ x, y, kind: 'tag', name: b.name }),
    t,
  }))
  const stashRows = stashes.map((s) => renderStashRow(s, {
    onMenu: (x, y) => setMenu({ x, y, kind: 'stash', stash: s }),
    moreLabel: t('menu.more'),
  }))
  // Worktrees: only the *linked* ones (the primary work tree is the checkout
  // this panel already represents — Branches covers it, so listing it here
  // would just duplicate the repo). A flat list: paths, not names, so no `/`
  // folding. Sorted by branch, then path. Empty ⇒ the group is not rendered.
  const worktrees = useMemo(() => {
    return [...(tree?.worktrees ?? [])]
      .filter((w) => !w.isMain)
      .sort((a, b) => (a.branch ?? a.path).localeCompare(b.branch ?? b.path))
  }, [tree])
  // Tell the rail how many linked work trees exist so its Worktrees icon can
  // appear/disappear with the group; 0 hides the icon.
  const onWorktreesLoaded = props.onWorktreesLoaded
  const worktreeCount = worktrees.length
  useEffect(() => {
    onWorktreesLoaded?.(worktreeCount)
  }, [onWorktreesLoaded, worktreeCount])
  const worktreeRows = worktrees.map((w) => renderWorktreeRow(w, selection, {
    onSelect,
    onReveal: () => onRevealWorktree(w.path),
    onMenu: (x, y) => setMenu({ x, y, kind: 'worktree', worktree: w }),
    t,
  }))
  // Remote-tracking refs grouped by remote name (`origin/main` → folder
  // `origin`), same folder component as local branches. Keys are prefixed so
  // they never collide with local folders in the shared collapsed set. Unlike
  // local branches, the default branch is *not* hoisted out of its remote: it
  // stays inside the `origin` folder, leading it, so the folder keeps owning
  // all of its refs (and the row carries the "default" badge).
  const { remoteNodes } = useMemo(() => {
    const flat = (tree?.remote ?? []).slice(0, 50)
    const primary = (tree?.remotes.includes('origin') ?? false) ? 'origin' : tree?.remotes[0]
    const defName = tree?.defaultBranch != null && primary !== undefined ? `${primary}/${tree.defaultBranch}` : null
    return { remoteNodes: buildBranchFolderTree(flat, { pinnedRef: defName }) }
  }, [tree])
  const remoteLeafCbsFor = (name: string): BranchRowCbs => ({
    onSelect,
    // Double-click opens the Track dialog (create a local tracking branch);
    // explicit detached checkout stays in the right-click menu.
    onCheckout: () => onOpenModal('track', name, local.map((b) => b.name)),
    onMenu: (x, y) => setMenu({ x, y, kind: 'remote', name }),
    t,
  })
  const remoteRows = renderRemoteNodes(remoteNodes, {
    folderOpen,
    onToggleFolder: toggleFolder,
    onFolderMenu: (remoteName, x, y) => setMenu({ x, y, kind: 'remote-folder', name: remoteName }),
    remoteUrls: tree?.remoteUrls ?? {},
    knownRemotes: tree?.remotes ?? [],
    selection,
    leafCbsFor: remoteLeafCbsFor,
    t,
  })
  const sep = (key: string): MenuItem => ({ key, separator: true })
  const menuItems: readonly MenuItem[] = menu === null ? [] : menu.kind === 'stash-create'
    ? [
      { key: 'ns', label: t('side.newStash'), onSelect: () => onOpenModal('stash') },
    ]
    : menu.kind === 'branch'
    ? [
      ...(menu.current ? [] : [
        {
          // A branch held by another work tree cannot be checked out here, so
          // the entry becomes "open that work tree" instead of a checkout that
          // must fail.
          key: 'co',
          label: checkoutBlockedBy((menu as { name: string }).name) !== null
            ? t('side.openWorktree')
            : t('side.checkout'),
          onSelect: () => {
            const n = (menu as { name: string }).name
            const at = checkoutBlockedBy(n)
            if (at !== null) { onRevealWorktree(at); return }
            void run({ kind: 'branch-checkout', name: n })
          },
        },
        sep('s1'),
      ]),
      ...(pushRemote !== undefined ? [{
        key: 'push', label: t('menu.pushTo', { remote: pushRemote }),
        onSelect: () => onPushBranch((menu as { name: string }).name, pushRemote),
      }] : []),
      ...(menu.current ? [] : [{
        key: 'mg', label: t('side.merge'),
        onSelect: () => onOpenModal('merge', (menu as { name: string }).name),
      }]),
      sep('s2'),
      {
        key: 'nb', label: t('menu.createBranchAt'),
        onSelect: () => onOpenModal('branch', (menu as { name: string }).name),
      },
      {
        key: 'nt', label: t('menu.createTagAt'),
        onSelect: () => onOpenModal('tag', (menu as { name: string }).name),
      },
      // Also the only way to create the first work tree: the Worktrees group
      // (and its + button) stays hidden until a linked work tree exists.
      {
        key: 'wt', label: t('side.worktreeAt', { ref: (menu as { name: string }).name }),
        onSelect: () => onNewWorktree((menu as { name: string }).name),
      },
      sep('s3'),
      {
        key: 'rn', label: t('menu.rename'),
        onSelect: () => onRenameBranch((menu as { name: string }).name),
      },
      { key: 'cp', label: t('menu.copyBranchName'), onSelect: () => void copyText((menu as { name: string }).name) },
      ...(menu.current ? [] : [{
        key: 'del', label: t('side.delete'), danger: true,
        onSelect: () => {
          const delName = (menu as { name: string }).name
          const delRemote = deleteRemoteFor(delName)
          const wt = checkoutBlockedBy(delName)
          onDeleteRef('branch', delName, {
            ...(delRemote ?? {}),
            ...(wt !== null ? { worktree: wt } : {}),
          })
        },
      }]),
    ]
    : menu.kind === 'stash'
    ? [
      { key: 'ap', label: t('side.apply'), onSelect: () => onApplyStash(menu.stash) },
      { key: 'rn', label: t('menu.rename'), onSelect: () => onRenameStash(menu.stash) },
      sep('s1'),
      { key: 'dr', label: t('side.drop'), danger: true, onSelect: () => onDropStash(menu.stash) },
    ]
    : menu.kind === 'remote'
    ? [
      { key: 'co', label: t('menu.checkoutRemote'), onSelect: () => onCheckoutRef(menu.name, '') },
      sep('s1'),
      {
        key: 'mg', label: t('side.merge'),
        onSelect: () => onOpenModal('merge', menu.name),
      },
      sep('s2'),
      {
        key: 'nb', label: t('menu.createBranchAt'),
        onSelect: () => onOpenModal('branch', menu.name),
      },
      {
        key: 'nt', label: t('menu.createTagAt'),
        onSelect: () => onOpenModal('tag', menu.name),
      },
      sep('s3'),
      { key: 'cp', label: t('menu.copyBranchName'), onSelect: () => void copyText(menu.name) },
      {
        key: 'del', label: t('side.delete'), danger: true,
        onSelect: () => onDeleteRef('remote-branch', (menu as { name: string }).name),
      },
    ]
    : menu.kind === 'remote-folder'
    ? [
      {
        key: 'edit', label: t('menu.editRemote', { remote: (menu as { name: string }).name }),
        onSelect: () => {
          const remoteName = (menu as { name: string }).name
          onEditRemote(remoteName, tree?.remoteUrls[remoteName] ?? '')
        },
      },
    ]
    : menu.kind === 'worktree'
    ? (() => {
      const wt = (menu as { worktree: GitWorktree }).worktree
      const removable = !wt.isMain && !wt.isCurrent
      const items: MenuItem[] = [
        { key: 'cp', label: t('side.copyWorktreePath'), onSelect: () => void copyText(wt.path) },
        { key: 'rv', label: t('side.revealWorktree'), onSelect: () => onRevealWorktree(wt.path) },
      ]
      if (wt.branch !== null) {
        items.push(
          sep('s1'),
          { key: 'nw', label: t('side.worktreeAt', { ref: wt.branch }), onSelect: () => onNewWorktree(wt.branch ?? undefined) },
        )
      }
      if (removable) {
        items.push(
          sep('s2'),
          { key: 'rm', label: t('side.removeWorktree'), danger: true, onSelect: () => onRemoveWorktree(wt) },
        )
      }
      return items
    })()
    : menu.kind === 'worktree-create'
    ? [
      { key: 'nw', label: t('side.newWorktree'), onSelect: () => onNewWorktree() },
      sep('s1'),
      { key: 'pr', label: t('side.pruneWorktrees'), onSelect: () => onPruneWorktrees() },
    ]
    : [
      { key: 'co', label: t('menu.checkoutTag'), onSelect: () => onCheckoutRef(menu.name, '') },
      sep('s1'),
      ...(pushRemote !== undefined ? [{
        key: 'push', label: t('menu.pushTo', { remote: pushRemote }),
        onSelect: () => onPushTag((menu as { name: string }).name, pushRemote),
      }] : []),
      sep('s2'),
      {
        key: 'nb', label: t('menu.createBranchAt'),
        onSelect: () => onOpenModal('branch', menu.name),
      },
      {
        key: 'nt', label: t('menu.createTagAt'),
        onSelect: () => onOpenModal('tag', menu.name),
      },
      sep('s3'),
      { key: 'cp', label: t('menu.copyTagName'), onSelect: () => void copyText(menu.name) },
      {
        key: 'del', label: t('side.delete'), danger: true,
        onSelect: () => onDeleteRef('tag', menu.name, { remotes: tree?.remotes ?? [] }),
      },
    ]

  return h('div', { className: drawer ? 'gp-side gp-side--drawer' : 'gp-side' }, [
    // Drawer header: the collapse control sits in the rail's own top cell row,
    // so the finger target does not move between open and closed states.
    drawer ? h('div', { key: 'dh', className: 'gp-side__dhead' }, [
      h('span', { key: 't', className: 'gp-side__dtitle' }, t('panel.tab')),
      h(Tip, {
        key: 'x', label: t('side.collapse'), side: 'right',
        children: h('button', {
          type: 'button', className: 'gp-icon-btn', 'aria-label': t('side.collapse'),
          onClick: () => { close() },
        }, h(PanelLeftIcon, { size: 15 })),
      }),
    ]) : null,
    h('div', { key: 'top', className: 'gp-side__top' }, [
      h('button', {
        key: 'local', type: 'button',
        className: `gp-side__nav${selection.view === 'local' ? ' gp-side__nav--active' : ''}`,
        onClick: () => onSelect({ view: 'local', refFilter: null }),
      }, [
        h('span', { key: 'l' }, t('side.local')),
        changeCount > 0 ? h('span', { key: 'b', className: 'gp-side__badge' }, String(changeCount)) : null,
      ]),
      h('button', {
        key: 'commits', type: 'button',
        className: `gp-side__nav${selection.view === 'commits' ? ' gp-side__nav--active' : ''}`,
        onClick: () => onSelect({ view: 'commits', refFilter: selection.refFilter }),
      }, t('side.commits')),
    ]),
    h('div', { key: 'net', className: 'gp-side__net' }, [
      h(Tip, {
        key: 'fetch', label: t('side.fetch'),
        children: h('button', { type: 'button', onClick: () => onOpenModal('fetch') }, h(FetchIcon, { size: 15 })),
      }),
      h(Tip, {
        key: 'pull', label: t('side.pull'),
        children: h('button', { type: 'button', onClick: () => onOpenModal('pull') }, h(PullIcon, { size: 15 })),
      }),
      h(Tip, {
        key: 'push', label: t('side.push'),
        children: h('button', { type: 'button', onClick: () => onOpenModal('push') }, h(PushIcon, { size: 15 })),
      }),
    ]),
    error ? h('div', { key: 'err', className: 'gp-side__error' }, t('overview.branchesError')) : null,
    // Dismissible, so a blocked checkout does not leave a permanent banner.
    actionError !== null ? h('div', {
      key: 'aerr', className: 'gp-side__error gp-side__error--action', role: 'alert',
      title: actionError, onClick: () => setActionError(null),
    }, [h('span', { key: 't', className: 'gp-side__error-text' }, actionError), h('span', { key: 'x', className: 'gp-side__error-x' }, '×')]) : null,
    // Groups live in their own scroll body so the drawer can keep the header,
    // view nav and sync toolbar pinned while the (potentially long) list
    // scrolls. Column mode leaves it a plain flex column: the outer
    // `.gp-plus__side` is already the scroll container there.
    h('div', { key: 'body', className: 'gp-side__body', ref: bodyRef }, [
      // Worktrees lead the groups, and only appear once a linked work tree
      // exists — a plain single-checkout repo (just the main work tree) shows
      // no group at all, keeping the common case uncluttered.
      worktreeCount > 0 ? h(Group, {
        key: 'worktrees', title: t('side.worktrees'), count: worktreeCount, open: !closed.has('worktrees'),
        onToggle: () => toggleClosed('worktrees'),
        headRef: (el) => registerHead('worktrees', el),
        // Right-click still offers New / Prune; the head itself only carries
        // refresh so the row stays as quiet as the other groups.
        onMenu: (x, y) => setMenu({ x, y, kind: 'worktree-create' }),
        actions: h(Tip, {
          label: t('side.refresh'),
          children: h('button', { type: 'button', 'aria-label': t('side.refresh'), onClick: () => setReloadSeq((n) => n + 1) }, h(RefreshIcon, { size: 15 })),
        }),
        children: worktreeRows,
      }) : null,
      h(Group, {
        key: 'branches', title: t('side.branches'), count: local.length, open: !closed.has('branches'),
        onToggle: () => toggleClosed('branches'),
        headRef: (el) => registerHead('branches', el),
        actions: h(Tip, {
          label: t('side.refresh'),
          children: h('button', { type: 'button', onClick: () => setReloadSeq((n) => n + 1) }, h(RefreshIcon, { size: 15 })),
        }),
        children: branchRows,
      }),
      h(Group, {
        key: 'tags', title: t('side.tags'), count: tags.length, open: !closed.has('tags'),
        onToggle: () => toggleClosed('tags'),
        headRef: (el) => registerHead('tags', el),
        actions: null,
        children: tagRows,
      }),
      h(Group, {
        key: 'stashes', title: t('side.stashes'), count: snapshot.stashCount, open: !closed.has('stashes'),
        onToggle: () => toggleClosed('stashes'),
        headRef: (el) => registerHead('stashes', el),
        onMenu: (x, y) => setMenu({ x, y, kind: 'stash-create' }),
        actions: null,
        children: stashRows,
      }),
      h(Group, {
        key: 'remotes', title: t('side.remotes'), count: (tree?.remote ?? []).length, open: !closed.has('remotes'),
        onToggle: () => toggleClosed('remotes'),
        headRef: (el) => registerHead('remotes', el),
        actions: null,
        children: remoteRows,
      }),
    ]),
    menu !== null ? h(ContextMenu, { key: 'menu', x: menu.x, y: menu.y, items: menuItems, onClose: () => setMenu(null) }) : null,
  ])
}

interface BranchRowCbs {
  readonly onSelect: SidebarProps['onSelect']
  readonly onCheckout: () => void
  readonly onMenu: (x: number, y: number) => void
  readonly t: SidebarProps['t']
}

/**
 * Touch entry to the row's right-click menu: CSS keeps it hidden on desktop
 * (right-click owns menus there) and shows it in narrow mode, where there is
 * no hover or right-click to reveal row actions with.
 */
function moreButton(label: string, onOpen: (x: number, y: number) => void): JSX.Element {
  return h('span', { key: 'more', className: 'gp-row-more' }, h(Tip, {
    label,
    children: h('button', {
      type: 'button', className: 'gp-icon-btn gp-more-btn', 'aria-label': label,
      onClick: (e: Event) => { e.stopPropagation(); const p = menuAnchorAt(e); onOpen(p.x, p.y) },
    }, h(MoreIcon, { size: 15 })),
  }))
}

function renderBranchRow(
  b: GitBranch,
  current: string | null,
  selection: SidebarSelection,
  cb: BranchRowCbs,
  opts?: { readonly displayName?: string; readonly depth?: number; readonly isDefault?: boolean },
): JSX.Element {
  const isCurrent = b.name === current
  const active = selection.view === 'commits' && selection.refFilter === b.name
  const cls = `gp-branch-row${active ? ' gp-branch-row--active' : ''}${isCurrent ? ' gp-branch-row--current' : ''}`
  // Offline remote check (host): `false` means no remote-tracking ref backs this
  // branch. The icon dims and the tooltip explains why; `undefined` (unknown)
  // renders normally so a remote-less repo never looks uniformly greyed.
  const localOnly = b.onRemote === false
  // Branch is live in a different work tree: `git checkout` would refuse it, so
  // the row says so up front (the double-click is blocked with the same text).
  const blockedAt = b.checkedOutAt ?? null
  const displayName = opts?.displayName ?? b.name
  const depth = opts?.depth ?? 0
  const isDefault = opts?.isDefault === true
  const blockedNote = blockedAt !== null ? cb.t('side.checkoutBlockedByWorktree', { path: blockedAt }) : ''
  const title = `${b.name}${b.shortHash ? ` (${b.shortHash})` : ''}${isDefault ? ` — ${cb.t('side.default')}` : ''}${localOnly ? ` — ${cb.t('side.localOnly')}` : ''}${blockedNote !== '' ? ` — ${blockedNote}` : ''}`
  return h('div', {
    key: `b-${b.name}`, className: cls, title,
    ...(depth > 0 ? { style: { paddingLeft: 22 + depth * 14 } } : {}),
    onClick: () => cb.onSelect({ view: 'commits', refFilter: active ? null : b.name }),
    onDoubleClick: () => { if (!isCurrent) cb.onCheckout() },
    onContextMenu: (e: { preventDefault: () => void; stopPropagation: () => void; clientX: number; clientY: number }) => { e.preventDefault(); e.stopPropagation(); cb.onMenu(e.clientX, e.clientY) },
  }, [
    h('span', {
      key: 'i',
      className: `gp-row-icon${localOnly ? ' gp-row-icon--local-only' : ''}`,
      title: localOnly ? cb.t('side.localOnly') : undefined,
      // A branch held by another work tree carries the worktree glyph instead
      // of the branch one, so the row matches its entry in the Worktrees group.
    }, h(blockedAt !== null ? WorktreeIcon : BranchIcon, { size: 13 })),
    h('span', { key: 'n', className: 'gp-tree-name' }, displayName),
    isDefault ? h('span', { key: 'd', className: 'gp-branch-row__default' }, cb.t('side.default')) : null,
    (b.ahead || b.behind) ? h('span', { key: 't', className: 'gp-branch-row__track' }, `${b.ahead ? `↑${b.ahead}` : ''}${b.behind ? `↓${b.behind}` : ''}`) : null,
    moreButton(cb.t('menu.more'), cb.onMenu),
  ])
}

function renderWorktreeRow(
  w: GitWorktree,
  selection: SidebarSelection,
  cb: {
    readonly onSelect: SidebarProps['onSelect']
    readonly onReveal: () => void
    readonly onMenu: (x: number, y: number) => void
    readonly t: SidebarProps['t']
  },
): JSX.Element {
  // Clicking a worktree filters All Commits to its branch (mirrors a branch
  // row); a detached/bare worktree has no branch, so the row is select-inert.
  const active = w.branch !== null && selection.view === 'commits' && selection.refFilter === w.branch
  const cls = `gp-branch-row${active ? ' gp-branch-row--active' : ''}`
  const name = basenameOf(w.path)
  // The checked-out branch is the row's trailing label, prefixed with the
  // branch glyph so it can never be misread as the work tree's own name (the
  // row reads: <icon> <dir> <badges> <branch-glyph> <branch>). A detached or
  // bare tree has no branch, so it shows its short HEAD instead.
  const branchLabel = w.branch ?? (w.head !== null ? `@${w.head.slice(0, 7)}` : '')
  // Only linked work trees reach this row: the primary one is filtered out
  // upstream, and the session's own checkout *is* the primary — so neither a
  // "primary" nor a "current" badge can ever apply here.
  const badges: JSX.Element[] = []
  if (w.detached) badges.push(h('span', { key: 'd', className: 'gp-wt-badge' }, cb.t('side.worktreeDetached')))
  if (w.locked) badges.push(h('span', { key: 'l', className: 'gp-wt-badge' }, cb.t('side.worktreeLocked')))
  if (w.prunable) badges.push(h('span', { key: 'p', className: 'gp-wt-badge gp-wt-badge--stale' }, cb.t('side.worktreePrunable')))
  return h('div', {
    key: `wt-${w.path}`, className: cls, title: `${w.path}${w.branch !== null ? ` (${w.branch})` : ''}`,
    onClick: () => { if (w.branch !== null) cb.onSelect({ view: 'commits', refFilter: active ? null : w.branch }) },
    onDoubleClick: () => cb.onReveal(),
    onContextMenu: (e: { preventDefault: () => void; stopPropagation: () => void; clientX: number; clientY: number }) => { e.preventDefault(); e.stopPropagation(); cb.onMenu(e.clientX, e.clientY) },
  }, [
    h('span', { key: 'i', className: 'gp-row-icon' }, h(WorktreeIcon, { size: 13 })),
    h('span', { key: 'n', className: 'gp-tree-name' }, name),
    ...badges,
    branchLabel !== ''
      ? h('span', { key: 't', className: 'gp-wt-branch', title: branchLabel }, [
        h('span', { key: 'bi', className: 'gp-wt-branch__icon' }, h(BranchIcon, { size: 10 })),
        branchLabel,
      ])
      : null,
    moreButton(cb.t('menu.more'), cb.onMenu),
  ])
}

/** Last path segment, tolerant of both `/` and `\\` separators. */
function basenameOf(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '')
  const idx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  return idx >= 0 ? trimmed.slice(idx + 1) : trimmed
}

function renderBranchNodes(
  nodes: readonly BranchTreeNode[],
  ctx: {
    readonly current: string | null
    readonly selection: SidebarSelection
    readonly folderOpen: ReadonlySet<string>
    readonly onToggleFolder: (path: string) => void
    readonly cbsFor: (name: string) => BranchRowCbs
  },
): JSX.Element[] {
  const out: JSX.Element[] = []
  for (const node of nodes) {
    if (node.kind === 'branch') {
      out.push(renderBranchRow(node.branch, ctx.current, ctx.selection, ctx.cbsFor(node.branch.name), {
        displayName: node.displayName,
        depth: node.depth,
      }))
    } else {
      const open = ctx.folderOpen.has(node.path)
      out.push(h('div', {
        key: `f-${node.path}`,
        className: 'gp-branch-folder',
        title: node.path,
        ...(node.depth > 0 ? { style: { paddingLeft: 22 + node.depth * 14 } } : {}),
        onClick: () => ctx.onToggleFolder(node.path),
      }, [
        h(ChevronIcon, { key: 'c', size: 11, open }),
        h('span', { key: 'i', className: 'gp-row-icon gp-branch-folder__icon' }, h(FolderIcon, { size: 13 })),
        h('span', { key: 'n', className: 'gp-tree-name' }, node.name),
        h('span', { key: 'cnt', className: 'gp-branch-row__track' }, String(node.count)),
      ]))
      if (open) out.push(...renderBranchNodes(node.children, ctx))
    }
  }
  return out
}

/**
 * Remote-tracking refs grouped by remote name. Leaves stay non-interactive
 * (as before); folders collapse like local ones. The top-level folder is the
 * remote itself and carries a remote-type icon — GitHub mark for github.com
 * endpoints, the branch glyph otherwise — instead of a folder icon. Deeper
 * levels are ordinary folders.
 */
function renderRemoteNodes(
  nodes: readonly BranchTreeNode[],
  ctx: {
    readonly folderOpen: ReadonlySet<string>
    readonly onToggleFolder: (key: string) => void
    readonly onFolderMenu: (remote: string, x: number, y: number) => void
    readonly remoteUrls: Record<string, string>
    readonly knownRemotes: readonly string[]
    readonly selection: SidebarSelection
    readonly leafCbsFor: (name: string) => BranchRowCbs
    readonly t: SidebarProps['t']
  },
): JSX.Element[] {
  const out: JSX.Element[] = []
  for (const node of nodes) {
    if (node.kind === 'branch') {
      // A remote-tracking ref is never the current branch; otherwise it
      // behaves exactly like a local row (click filters commits, double-click
      // confirms a detached checkout, right-click opens the remote menu).
      out.push(renderBranchRow(node.branch, null, ctx.selection, ctx.leafCbsFor(node.branch.name), {
        displayName: node.displayName,
        depth: node.depth,
        isDefault: node.isDefault === true,
      }))
    } else {
      const key = `remote/${node.path}`
      const open = ctx.folderOpen.has(key)
      const topRemote = node.depth === 0 ? node.path.split('/')[0] ?? '' : ''
      const known = topRemote !== '' && ctx.knownRemotes.includes(topRemote)
      const icon = node.depth === 0 && known
        ? (isGitHubRemote(ctx.remoteUrls[topRemote] ?? '') ? h(GitHubIcon, { size: 13 }) : h(BranchIcon, { size: 13 }))
        : h(FolderIcon, { size: 13 })
      // Only the top-level folder of a configured remote gets a menu (Edit);
      // nested folders stay toggle-only.
      const folderMenu = node.depth === 0 && known
        ? {
          onContextMenu: (e: { preventDefault: () => void; stopPropagation: () => void; clientX: number; clientY: number }) => {
            e.preventDefault()
            e.stopPropagation()
            ctx.onFolderMenu(topRemote, e.clientX, e.clientY)
          },
        }
        : {}
      out.push(h('div', {
        key: `f-${key}`,
        className: 'gp-branch-folder',
        title: node.path,
        ...(node.depth > 0 ? { style: { paddingLeft: 22 + node.depth * 14 } } : {}),
        onClick: () => ctx.onToggleFolder(key),
        ...folderMenu,
      }, [
        h(ChevronIcon, { key: 'c', size: 11, open }),
        h('span', { key: 'i', className: 'gp-row-icon gp-branch-folder__icon' }, icon),
        h('span', { key: 'n', className: 'gp-tree-name' }, node.name),
        h('span', { key: 'cnt', className: 'gp-branch-row__track' }, String(node.count)),
        node.depth === 0 && known ? moreButton(ctx.t('menu.more'), (x, y) => ctx.onFolderMenu(topRemote, x, y)) : null,
      ]))
      if (open) out.push(...renderRemoteNodes(node.children, ctx))
    }
  }
  return out
}

interface TagRowCbs {
  readonly onSelect: SidebarProps['onSelect']
  readonly onCheckout: () => void
  readonly onMenu: (x: number, y: number) => void
  readonly t: SidebarProps['t']
}

function renderTagRow(b: GitBranch, isActive: boolean, cb: TagRowCbs): JSX.Element {
  return h('div', {
    key: `t-${b.name}`, className: `gp-branch-row${isActive ? ' gp-branch-row--active' : ''}`, title: b.name,
    onClick: () => cb.onSelect({ view: 'commits', refFilter: isActive ? null : b.name }),
    onDoubleClick: () => cb.onCheckout(),
    onContextMenu: (e: { preventDefault: () => void; stopPropagation: () => void; clientX: number; clientY: number }) => { e.preventDefault(); e.stopPropagation(); cb.onMenu(e.clientX, e.clientY) },
  }, [
    h('span', { key: 'i', className: 'gp-row-icon' }, h(TagIcon, { size: 13 })),
    h('span', { key: 'n', className: 'gp-tree-name' }, b.name),
    moreButton(cb.t('menu.more'), cb.onMenu),
  ])
}

function renderStashRow(
  s: StashEntry,
  cb: { readonly onMenu: (x: number, y: number) => void; readonly moreLabel: string },
): JSX.Element {
  return h('div', {
    key: `s-${s.index}`, className: 'gp-branch-row', title: s.message,
    onContextMenu: (e: { preventDefault: () => void; stopPropagation: () => void; clientX: number; clientY: number }) => {
      e.preventDefault()
      e.stopPropagation()
      cb.onMenu(e.clientX, e.clientY)
    },
  }, [
    h('span', { key: 'i', className: 'gp-row-icon' }, h(StashIcon, { size: 13 })),
    h('span', { key: 'n', className: 'gp-tree-name' }, s.message),
    moreButton(cb.moreLabel, cb.onMenu),
  ])
}

function Group(props: {
  readonly title: string
  readonly count?: number
  readonly open: boolean
  readonly onToggle: () => void
  readonly onMenu?: (x: number, y: number) => void
  /** Drawer mode: collects the head element for scroll-to-group. */
  readonly headRef?: (el: HTMLDivElement | null) => void
  readonly actions: JSX.Element | readonly (JSX.Element | null)[] | null
  readonly children: readonly (JSX.Element | null)[]
}): JSX.Element {
  return h('div', { className: 'gp-branch-group' }, [
    h('div', {
      key: 'h', className: 'gp-branch-group__head', onClick: props.onToggle,
      ref: props.headRef,
      ...(props.onMenu !== undefined ? {
        onContextMenu: (e: { preventDefault: () => void; clientX: number; clientY: number }) => {
          e.preventDefault()
          props.onMenu!(e.clientX, e.clientY)
        },
      } : {}),
    }, [
      h(ChevronIcon, { key: 'c', size: 11, open: props.open }),
      `${props.title}${props.count !== undefined ? ` (${props.count})` : ''}`,
      props.actions !== null ? h('span', { key: 'a', className: 'gp-side__hact', onClick: (e: { stopPropagation: () => void }) => e.stopPropagation() }, props.actions) : null,
    ]),
    props.open ? h('div', { key: 'b' }, props.children) : null,
  ])
}

export function readSidebarWidth(): number {
  try {
    const v = Number(localStorage.getItem(WIDTH_KEY))
    if (Number.isFinite(v) && v >= 200 && v <= 480) return v
  } catch { /* ignore */ }
  return 260
}

export function writeSidebarWidth(width: number): void {
  try { localStorage.setItem(WIDTH_KEY, String(width)) } catch { /* ignore */ }
}

export { WIDTH_KEY }
