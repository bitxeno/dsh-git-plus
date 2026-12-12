/**
 * git output parsers: porcelain status, log, branch, numstat, name-status.
 * Pure functions over raw stdout, no I/O.
 */
import type { GitBranch, GitChange, GitFileStat, GitWorktree, GraphCommit, GitRef, StashEntry, AuthorInfo } from './types.ts';
/**
 * Parse `git status --porcelain=v1 -z`. A mixed XY (both non-space, e.g. MM)
 * is split into a staged side (X) and an unstaged side (Y). Untracked (??) is
 * a single unstaged entry. Real conflicts (UU/AA/DD…) stay one entry.
 */
export declare function parseStatus(stdout: string): GitChange[];
/**
 * Parse a graph log emitted with the record format:
 *   %H%x1f%h%x1f%P%x1f%an%x1f%ae%x1f%aI%x1f%D%x1f%s%x1e
 * (unit sep 0x1f between fields, record sep 0x1e between commits.)
 */
export declare function parseGraphLog(stdout: string): GraphCommit[];
/** Parse the `%D` decoration into structured refs. */
export declare function parseRefs(decoration: string): GitRef[];
/**
 * Strip one known namespace prefix from a full refname
 * (`refs/heads/Go` → `Go`). The caller queries one namespace at a time, so a
 * single strip is exact — including a branch literally named `heads/foo`
 * (`refs/heads/heads/foo` → `heads/foo`). Anything without the prefix passes
 * through untouched.
 *
 * Why not `%(refname:short)`: `:short` is the *shortest unambiguous*
 * abbreviation, so a branch collides into a longer form whenever another ref
 * reads the same short (e.g. branch `Go` vs tag `go` yields `heads/Go`,
 * and the tag yields `tags/go`). Full names have no such aliasing.
 */
export declare function stripRefNamespace(refname: string, namespace: 'heads' | 'remotes' | 'tags'): string;
/** Parse `git for-each-ref` branch lines: `name\0shortHash\0track\0upstream`. */
export declare function parseBranches(stdout: string): GitBranch[];
/**
 * Mark which local branches also exist on a remote, judged purely from local
 * state — no network probe. A branch is remote-backed when its configured
 * upstream is a remote-tracking ref that still exists, or when some remote
 * tracks a branch of the same name (`refs/remotes/<remote>/<name>`).
 *
 * `remotes` are the configured remote names; `remote` the fetched
 * remote-tracking refs, or `null` when that listing could not be read (a
 * failed command is *unknown*, not empty, and must not mark anything).
 *
 * With no remote configured nothing is marked (`onRemote` stays `undefined`):
 * there is no remote for a branch to be absent from, so a purely local repo is
 * left alone rather than greying its whole list. Once a remote is configured, a
 * branch with no matching remote-tracking ref is local-only — including the
 * case of an empty `remote` list, which is exactly a remote that has been
 * added but never fetched or pushed to (nothing of ours is on it yet).
 */
export declare function markRemotePresence(local: readonly GitBranch[], remote: readonly GitBranch[] | null, remotes: readonly string[]): GitBranch[];
/**
 * Parse `git remote -v` (`<name>\t<url> (fetch|push)` per line) into one URL
 * per remote, preferring the fetch URL; a push-only line fills in when fetch
 * is absent. Drives the sidebar's per-remote (GitHub vs plain git) icons.
 */
export declare function parseRemoteUrls(stdout: string): Record<string, string>;
/** Parse `git for-each-ref` tag lines: `name\0shortHash` per line. */
export declare function parseTags(stdout: string): GitBranch[];
/**
 * Parse `git worktree list --porcelain`: records are blank-line separated and
 * each line is `key value` (or a bare flag key such as `bare` / `detached` /
 * `locked` / `prunable`). `isMain`/`isCurrent` are not in the output — the host
 * fills them from context — so this returns the raw fields only.
 */
export declare function parseWorktrees(stdout: string): Omit<GitWorktree, 'isMain' | 'isCurrent'>[];
/**
 * Mark local branches that another work tree currently has checked out.
 *
 * `git checkout <branch>` fails when that branch is live in a different work
 * tree ("already used by worktree at ..."), so the sidebar needs to know which
 * branches those are *before* offering a checkout. `worktrees` is the parsed
 * `git worktree list`; `root` is the session's own work-tree root, whose branch
 * is excluded (checking that one out again is a no-op, not a conflict).
 */
export declare function markWorktreeCheckouts(local: readonly GitBranch[], worktrees: readonly Pick<GitWorktree, 'path' | 'branch' | 'isCurrent'>[], root: string): GitBranch[];
/** Parse `git log --format=%an%x00%ae` author lines: first-seen email wins. */
export declare function parseAuthors(stdout: string): AuthorInfo[];
/**
 * Parse `git show --name-status -z` into stats with an explicit state machine:
 * read a status token, then consume exactly the paths it owns (2 for R/C, 1
 * otherwise). A malformed token stops the scan rather than silently shifting
 * every later field, so one bad entry can't corrupt the whole list.
 */
export declare function parseNameStatus(stdout: string): GitFileStat[];
/** Sum `git diff --numstat` output: { insertions, deletions }. Binary rows ("-") skipped. */
export declare function sumNumstat(stdout: string): {
    insertions: number;
    deletions: number;
};
/**
 * Parse `git stash list --format=%gd%00%gs%00%aI%00%P%00%H`:
 * one line per entry, NUL-separated fields. Failure yields [] upstream.
 */
export declare function parseStashList(stdout: string): StashEntry[];
export interface BranchHeader {
    readonly branch: string | null;
    readonly ahead: number;
    readonly behind: number;
}
/**
 * Parse the `## ...` lead field of `git status -b --porcelain=v1 -z`:
 * `## main...origin/main [ahead 2]`, `## main`, `## HEAD (no branch)`,
 * `## No commits yet on main`. Detached covers rebase/bisect variants.
 */
export declare function parseBranchHeader(field: string): BranchHeader;
