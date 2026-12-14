# 开发方案：左侧导航新增 Worktree 分组（显示与处理）

> 目标：在左侧导航 Sidebar 的 **Branches 分组上方**新增一个可折叠的 **Worktrees 分组**，
> 展示 `git worktree list` 的全部工作树（主工作树 + 链接工作树），并支持新建 / 删除 / 修剪 /
> 复制路径 / 在 Finder 显示等处理操作；窄屏 rail 增加对应图标入口。

---

## 1. 现状与关键代码位置

| 关注点 | 文件 | 说明 |
| --- | --- | --- |
| Sidebar 分组渲染 | `src/client/Sidebar.tsx` | `Group` 组件 + `BranchTree` 状态 + `Promise.all([branches, tags, stash-list])` 拉取；`body` 里按 `branches → tags → stashes → remotes` 顺序渲染 |
| 分支目录折叠算法 | `src/client/branch-groups.ts` | `buildBranchFolderTree`（worktree 是扁平列表，**不需要**目录折叠，仅排序） |
| 窄屏 rail | `src/client/SidebarRail.tsx` | `RailGroup = 'branches' \| 'tags' \| 'stashes' \| 'remotes'`，图标 cell |
| Panel 装配 | `src/client/Panel.tsx` | Sidebar props、rail 装配、`renderModal` 弹窗分发、`ModalState` |
| 只读查询 | `src/host/queries.ts` | `runQuery` 的 `switch` 分发；`queryBranches` 参考实现 |
| 命令执行 | `src/host/actions.ts` | `planAction` 生成 argv；`runAction` 执行；`worktree-add` 目前是 **V2 stub（返回 `not-implemented`）** |
| 数据模型 | `src/host/types.ts` | `GitQuery` / `GitQueryResult` / `GitAction`；已有 `worktree-add` 类型（V2 占位）与 `WorktreeStats`（**无关**，勿混名） |
| 纯函数解析 | `src/host/parser.ts` | `parseBranches` 等，供 testkit 单测 |
| 校验 | `src/host/validate.ts` | `isSafePath` / `isSafeBranchName` / `isSafeRev` |
| 文案 | `src/client/locales.ts` | `zh` 为 key 源，`en: Record<GitKey, string>`（新增 key 两边都要加，TS 强校验） |
| 图标 / 样式 | `src/client/icons.tsx` / `src/client/styles.ts` | 内联 SVG 图标；`.gp-branch-row` / `.gp-branch-group` 复用 |
| 测试 | `test/unit/*.test.mjs` + `src/client/testkit.ts` | 纯函数经 `lib/testkit.mjs` 导入测试 |

> 复用点：`worktree-add` 的动作类型已存在，实现它是「补齐 V2 stub」，改动面最小；
> 展示层完全复用现有的 `Group` / `gp-branch-row` / 行菜单 / `ContextMenu` / `Tip` 基础设施。

---

## 2. 数据模型设计（`src/host/types.ts`）

新增工作树类型（命名避开已有的 `WorktreeStats`）：

```ts
/** 一条 `git worktree list --porcelain` 记录。 */
export interface GitWorktree {
  readonly path: string            // 绝对路径
  readonly head: string | null     // 完整 sha；bare 工作树可能为 null
  readonly branch: string | null   // 短分支名（去掉 refs/heads/）；detached/bare 为 null
  readonly bare: boolean
  readonly detached: boolean
  readonly locked: boolean
  readonly prunable: boolean
  /** 主工作树（`git worktree list` 的第一条）。 */
  readonly isMain: boolean
  /** 当前会话仓库根所在工作树（path === 会话 repo root）。 */
  readonly isCurrent: boolean
}
```

查询协议扩展：

```ts
export type GitQuery =
  | ...
  | { readonly kind: 'worktree-list' }

export type GitQueryResult =
  | ...
  | { readonly kind: 'worktree-list'; readonly worktrees: readonly GitWorktree[] }
```

动作扩展（`worktree-add` 补字段，新增 remove / prune）：

```ts
| {
  readonly kind: 'worktree-add'
  readonly path: string           // 绝对路径
  readonly branch?: string        // 已有分支/commit 起点
  readonly newBranch?: string     // 用 -b 新建分支
  readonly detach?: boolean       // --detach
  readonly force?: boolean        // --force
}
| { readonly kind: 'worktree-remove'; readonly path: string; readonly force?: boolean }
| { readonly kind: 'worktree-prune' }
// 可选 V2：worktree-lock / worktree-unlock / worktree-move
```

---

## 3. Host 层实现

### 3.1 解析（`src/host/parser.ts`）

`git worktree list --porcelain` 以**空行分隔记录**，每行 `key value`：

```
worktree /abs/path/main
HEAD 26ceb38...
branch refs/heads/main

worktree /abs/path/feature-x
HEAD abc1234...
branch refs/heads/feature/x
locked

worktree /abs/path/detached
HEAD def5678...
detached

worktree /abs/path/gone
HEAD 0000000...
prunable gitdir file points to non-existent location
```

```ts
/** 解析 porcelain 记录（纯函数，isMain/isCurrent 由 host 依据上下文补）。 */
export function parseWorktrees(stdout: string): Omit<GitWorktree, 'isMain' | 'isCurrent'>[] {
  const out = []
  for (const block of stdout.split(/\n\s*\n/)) {
    const rec = { path: '', head: null, branch: null, bare: false, detached: false, locked: false, prunable: false }
    for (const line of block.split('\n')) {
      if (line === '') continue
      const [key, ...rest] = line.split(' ')
      const val = rest.join(' ')
      if (key === 'worktree') rec.path = val
      else if (key === 'HEAD') rec.head = val
      else if (key === 'branch') rec.branch = stripRefNamespace(val, 'heads')
      else if (key === 'bare') rec.bare = true
      else if (key === 'detached') rec.detached = true
      else if (key === 'locked') rec.locked = true
      else if (key === 'prunable') rec.prunable = true
    }
    if (rec.path !== '') out.push(rec)
  }
  return out
}
```

### 3.2 查询（`src/host/queries.ts`）

在 `runQuery` 的 `switch` 中新增：

```ts
case 'worktree-list': return await queryWorktrees(deps, root)
```

```ts
async function queryWorktrees(deps: SnapshotDeps, root: string): Promise<GitQueryResponse> {
  const res = await runCommand(deps.run, ['git', 'worktree', 'list', '--porcelain'], root, 'worktree-list', deps.signal)
  if (!('run' in res) || res.run.exitCode !== 0) return { ok: true, value: { kind: 'worktree-list', worktrees: [] } }
  const raw = parseWorktrees(res.run.stdout)
  // isMain：第一条；isCurrent：realpath 与会话 root 相同（root 已是 realpath）。
  const worktrees = await Promise.all(raw.map(async (w, i) => ({
    ...w,
    isMain: i === 0,
    isCurrent: (await realpathSafe(deps, w.path)) === root,
  })))
  return { ok: true, value: { kind: 'worktree-list', worktrees } }
}
```

> `realpathSafe` 失败时回退原始 path 比较；不因单个工作树 realpath 失败而整体失败。

### 3.3 动作（`src/host/actions.ts`）

`planAction` 中把 `worktree-add` 从 stub 分支移出，改为：

```ts
case 'worktree-add': {
  if (!isSafeWorktreePath(action.path)) return { error: 'invalid-path', message: `bad worktree path: ${action.path}` }
  const args = ['git', 'worktree', 'add']
  if (action.force) args.push('--force')
  if (action.detach) args.push('--detach')
  if (action.newBranch) { const bad = safeBranch(action.newBranch); if (bad) return bad; args.push('-b', action.newBranch) }
  args.push(action.path)                       // 绝对路径；前面已保证不以 '-' 开头
  if (action.branch) { if (!isSafeRev(action.branch)) return { error: 'invalid-name', message: 'bad start point' }; args.push(action.branch) }
  return { argv: [args] }
}
case 'worktree-remove': {
  if (!isSafeWorktreePath(action.path)) return { error: 'invalid-path', message: `bad worktree path: ${action.path}` }
  return { argv: [['git', 'worktree', 'remove', ...(action.force ? ['--force'] : []), action.path]] }
}
case 'worktree-prune':
  return { argv: [['git', 'worktree', 'prune']] }
```

并删除原 `case 'rebase': case 'worktree-add':` stub 中的 `worktree-add`。

**新增校验**（`src/host/validate.ts`）：

```ts
/** 工作树路径：绝对路径、无控制字符/换行、不以 '-' 开头、不含 '..' 段。 */
export function isSafeWorktreePath(path: string): boolean {
  if (path === '' || !isAbsolute(path)) return false
  if (path.startsWith('-')) return false
  if (/[\x00-\x1f\x7f]/.test(path)) return false
  return !path.split(/[\\/]/).some((s) => s === '..')
}
```

> 运行期 `runAction` 的失败分支已能透传 git 的 stderr（如「分支已被其他工作树检出」「路径已存在」「不能移除主/当前工作树」），
> 客户端只需展示。**主工作树 / 当前工作树禁止 remove** 由客户端菜单禁用 + 服务端 git 双重保证。

### 3.4 导出（`src/host/index.ts`、`src/client/types.ts`）

- `index.ts` 的 `export type { ... }` 增加 `GitWorktree`；`export { ... }` 增加 `parseWorktrees`。
- `src/client/types.ts` 的 re-export 增加 `GitWorktree`。

---

## 4. Client 层实现

### 4.1 Sidebar 展示（`src/client/Sidebar.tsx`）

1. `BranchTree` 增加 `worktrees: readonly GitWorktree[]`；拉取 effect 的 `Promise.all` 增加 `remote.query({ kind: 'worktree-list' })`，用 `queryAs(wRes, 'worktree-list')` 读取。
2. 在 `body` 中 **Branches 分组之前** 插入 Worktrees 分组：

```tsx
h(Group, {
  key: 'worktrees', title: t('side.worktrees'), count: worktrees.length,
  open: !closed.has('worktrees'), onToggle: () => toggleClosed('worktrees'),
  headRef: (el) => registerHead('worktrees', el),
  onMenu: (x, y) => setMenu({ x, y, kind: 'worktree-create' }),
  actions: h('span', { className: 'gp-side__hact' }, [
    /* 新建（+） */ h(Tip, { label: t('side.newWorktree'), children: h('button', {...onClick: () => onOpenModal('worktree')}, h(PlusIcon, { size: 15 })) }),
    /* 刷新 */ h(Tip, { label: t('side.refresh'), children: h('button', {...onClick: () => setReloadSeq(n => n + 1)}, h(RefreshIcon, { size: 15 })) }),
  ]),
  children: worktreeRows,
})
```

3. 行渲染（`renderWorktreeRow`，仿 `renderBranchRow`）：
   - 图标 `WorktreeIcon`；名称 = `basename(path)`；副标/`track` 显示分支名或 `HEAD@短sha`。
   - 徽标：`isMain → 主`，`isCurrent → 当前`，`detached → 分离`，`locked → 锁定`，`prunable → 失效`（复用 `gp-branch-row__default` 之类的 pill 样式，新增少量变体）。
   - 交互：
     - **单击**：若 `branch != null` → `onSelect({ view:'commits', refFilter: branch })`（与分支行一致，便于查看该工作树提交）；否则 no-op。
     - **双击**：`onRevealWorktree(path)`（在 Finder/资源管理器显示）。
     - **右键 / more 按钮**：`setMenu({ kind:'worktree', worktree })`。
   - 排序：`isMain` 第一，其余按 `branch ?? path` 字母序。
4. `RowMenu` 增加 `{ kind:'worktree-create' }` 与 `{ kind:'worktree'; worktree: GitWorktree }` 两种，并在 `menuItems` 里给出条目：
   - worktree 行菜单：`复制路径` / `在 Finder 中显示` / `基于此新建工作树…`(preset 分支) / `删除工作树…`（`isMain || isCurrent` 时禁用）/（`prunable` 时）`修剪…`。
   - group 头菜单（worktree-create）：`新建工作树…` / `修剪失效工作树`(prune)。

### 4.2 窄屏 rail（`src/client/SidebarRail.tsx`）

- `RailGroup` 增加 `'worktrees'`。
- 在 branches 之前插入 cell：`cell('worktrees', t('side.worktrees'), h(WorktreeIcon,{size:20}), openGroup==='worktrees', null, () => onOpenGroup('worktrees'))`。
- `Sidebar` 的 `headRefs` / `revealGroup` 已按 group 名通用处理，drawer 展开滚动自动生效，无需额外改动。

### 4.3 弹窗（`src/client/modals/` + `Panel.tsx`）

- 新增 `CreateWorktreeModal`（`modals/CreateWorktreeModal.tsx`）：
  - 字段：路径（默认 `${repo 父目录}/${repo 名}-<branch>`，需绝对路径）、模式（`新分支 -b` / `已有分支|commit` / `分离 HEAD --detach`）、`--force` 勾选。
  - 提交 `{ kind:'worktree-add', path, ... }`。
- 删除：复用现有 `ConfirmModal`（`{ kind:'confirm', title, message, action:{ kind:'worktree-remove', path } }`），危险色。
- `Panel.tsx`：
  - `ModalState` 增加 `{ kind:'worktree'; presetBranch?: string }`。
  - `Sidebar` props 增加 `onNewWorktree(preset?)`、`onRemoveWorktree(wt)`、`onRevealWorktree(path)`、`onPruneWorktrees()`。
  - `renderModal` 增加 `if (modal.kind === 'worktree') return h(CreateWorktreeModal, {...})`。
  - `onOpenModal` 的 kind 联合里加入 `'worktree'`。

### 4.4 图标 / 样式 / 文案

- `icons.tsx`：新增 `WorktreeIcon`（建议：两个叠放的圆角方块 + 一条分支线，区分于 `BranchIcon` / `FolderIcon`）与 `PlusIcon`（如无）。
- `styles.ts`：新增 `.gp-wt-badge` 及主/当前/失效变体（可用 `color-mix` 复用现有 pill 方案）；行直接复用 `.gp-branch-row`。
- `locales.ts`（zh + en 同步新增）：
  `side.worktrees`、`side.newWorktree`、`side.removeWorktree`、`side.pruneWorktrees`、`side.worktreeMain`、`side.worktreeCurrent`、`side.worktreeDetached`、`side.worktreeLocked`、`side.worktreePrunable`、`side.copyWorktreePath`、`side.revealWorktree`、`side.worktreeAt`、`modal.createWorktree`、`modal.worktreePath`、`modal.worktreeBranch`、`modal.worktreeNewBranch`、`modal.worktreeDetach`、`modal.worktreeForce`、`modal.removeWorktreeTitle`、`modal.removeWorktreeConfirm` 等。

---

## 5. 状态与刷新

- 工作树列表随 `branches/tags/stash-list` 一起在 Sidebar effect 内拉取，依赖 `[remote, sessionId, refreshKey, reloadSeq]`（`refreshKey = snapshot.checkedAt`），天然随轮询刷新。
- 任何工作树动作成功后：`run()` 里 `await onAction(...)` 返回新 snapshot 触发 `refreshKey` 变化；若担心 snapshot 不含 worktree，可在动作成功后额外 `setReloadSeq(n => n+1)` 强制重取工作树列表。
- 新增/删除/修剪后不改变选中态；删除当前/主工作树由菜单禁用阻止。

---

## 6. 边界情况

| 场景 | 处理 |
| --- | --- |
| 只有主工作树 | 仍显示分组（主工作树一条），作为「新建工作树」入口；避免分组凭空消失造成困惑 |
| `bare` 仓库 | 正常展示；无 branch，行单击 no-op |
| 目标分支已被其他工作树检出 | git 报错透传（`fatal: '...' is already checked out`） |
| 路径已存在 / 非空 | git 报错透传，提示用 `--force`（若适用） |
| 删除主工作树 / 当前工作树 | 菜单禁用；git 侧亦拒绝 |
| `prunable` 失效工作树 | 徽标「失效」，提供 `prune` 清理 |
| 路径过长 | 名称用 `basename` 截断 + `title` 全路径；复制路径菜单项 |
| 跨平台 | 路径展示用 host 原始分隔符；`reveal` 走已有平台分支（darwin/win32/linux） |
| 命名冲突 | 类型名用 `GitWorktree`，与 `WorktreeStats` 区分；locale key 用 `worktree*` 前缀 |

> 「切换到某个工作树 / 用该工作树开新会话」超出本插件作用域（涉及会话 cwd 切换），
> 本期仅做 **显示 + 增删修剪 + 路径操作**，如需再做单独评估。

---

## 7. 测试计划

单元（`test/unit/`，纯函数经 `src/client/testkit.ts` 导出）：

- `parseWorktrees`：主/链接、`detached`、`locked`、`prunable`、`bare`、空行分隔、`branch refs/heads/x` 去前缀。
- `planAction`：`worktree-add`（含 `-b` / `--detach` / `--force` / 起点）、`worktree-remove`（含 `--force`）、`worktree-prune` 的 argv 断言。
- `isSafeWorktreePath`：绝对/相对、`..`、前导 `-`、控制字符用例。
- `queryWorktrees` 的 `isMain/isCurrent` 标注（可用伪 runner 注入 porcelain 输出）。

手工 / 冒烟：

- GUI 新建（新分支 / 已有分支 / 分离）→ 列表出现 → 单击过滤提交、双击 Finder、复制路径。
- 删除非主非当前工作树 → 列表消失；尝试删主/当前 → 菜单禁用。
- `prunable` 工作树 → prune 后消失。
- 窄屏：rail 出现 worktree 图标 → 抽屉展开并滚动到该分组。
- `npm run check`（typecheck + unit）通过。

---

## 8. 实施阶段（里程碑）

1. **Host 数据**：`types.ts`（GitWorktree / query / action）+ `parser.ts`（parseWorktrees）+ `queries.ts`（queryWorktrees）+ 导出。
2. **Host 动作**：`actions.ts` 实现 add/remove/prune + `validate.ts` 的 `isSafeWorktreePath`；移除 stub。
3. **Client 展示**：Sidebar 分组 + 行渲染 + 图标 + 文案（zh/en）。
4. **Client 处理**：行菜单 + `CreateWorktreeModal` + 删除确认 + rail 图标 + Panel 装配。
5. **测试 + 文档 + 构建**：单测、README/截图更新、`npm run build` / `deploy:local`。

每阶段可独立提交（`feat(worktree): ...`），阶段 1–2 完成后可先用 RPC 冒烟，再做 UI。

---

## 9. 涉及文件清单

| 文件 | 改动 |
| --- | --- |
| `src/host/types.ts` | 新增 `GitWorktree`；扩展 `GitQuery`/`GitQueryResult`/`GitAction` |
| `src/host/parser.ts` | 新增 `parseWorktrees` |
| `src/host/queries.ts` | 新增 `queryWorktrees` + switch 分支 |
| `src/host/actions.ts` | 实现 `worktree-add`；新增 `worktree-remove`/`worktree-prune`；移除 stub |
| `src/host/validate.ts` | 新增 `isSafeWorktreePath` |
| `src/host/index.ts` | 导出 `GitWorktree` / `parseWorktrees` |
| `src/client/types.ts` | re-export `GitWorktree` |
| `src/client/Sidebar.tsx` | 分组 + 行渲染 + 行菜单 + 拉取 |
| `src/client/SidebarRail.tsx` | `RailGroup` + worktree cell |
| `src/client/Panel.tsx` | `ModalState` + props + `renderModal` |
| `src/client/modals/CreateWorktreeModal.tsx` | 新增 |
| `src/client/icons.tsx` | `WorktreeIcon`（+`PlusIcon`） |
| `src/client/styles.ts` | worktree 徽标样式 |
| `src/client/locales.ts` | zh/en 新增 key |
| `src/client/testkit.ts` | 导出 `parseWorktrees` / `isSafeWorktreePath` |
| `test/unit/git-plus.test.mjs` | 新增用例 |
| `README.md` / `README.zh.md` | 使用说明（可选） |

---

## 10. 开放问题（待确认）

1. 只有主工作树时是否仍显示该分组？（建议：显示）
2. 是否要「基于工作树开新会话/切换会话 cwd」？（建议：本期不做）
3. 新建工作树的默认目录规则（建议：`<repo>-<branch>` 同级目录）。
4. 是否需要 `lock/unlock`、`move`？（建议：V2）
