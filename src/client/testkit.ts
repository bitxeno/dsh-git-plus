/**
 * Test kit barrel: re-exports the pure client algorithms so `node --test`
 * can import them from a built ESM bundle (lib/testkit.mjs) without a
 * TypeScript loader. Not part of the plugin runtime.
 */
export { parseStatus, parseGraphLog, parseBranches, parseNameStatus, parseStashList, parseTags, markRemotePresence, parseBranchHeader, sumNumstat, parseRefs, stripRefNamespace, parseRemoteUrls, parseAuthors, parseWorktrees, markWorktreeCheckouts } from '../host/parser.ts'
export { parseMergeTreeConflicts } from '../host/queries.ts'
export { extractRepoAvatars, isGhPathName } from '../host/github.ts'
export { isSafePath, isSafeRev, isSafeBranchName, isSafeRemoteName, isSafeRemoteUrl, isSafeIgnorePattern, isSafeWorktreePath } from '../host/validate.ts'
export { planAction, planContinueAbort, pickDefaultRemote, resolvePushRemote, isNetworkCommand, partitionUntracked, isEmptyCherryPick, renameStashReflogEntry, stashReflogMessage } from '../host/actions.ts'
export { buildSideBySide, summarize, isBinaryDiff, isAddOnlyDiff, isDeleteOnlyDiff, isLargeDiff, diffLineCount, LARGE_DIFF_LINES, LARGE_DIFF_BYTES, extractAddedContent, extractDeletedContent, isImagePath, isSvgPath, intraLineDiff, spliceGap, contextRowsFromLines, flattenToUnified, GAP_STEP } from './diff.ts'
export { buildFileTree } from './file-tree.ts'
export { buildChangeMenuItems, buildSelectionMenuItems, dirKeyOf, isRowInSelection, isSelectedDirAlive, resolveMenuTarget, rowKeyOf, sideKeyOf } from './change-menu.ts'
export { buildBranchFolderTree, orderBranchesWithDefaultFirst, splitDefaultBranch, expandGroup } from './branch-groups.ts'
export { detectRemoteProtocol, convertRemoteUrl } from './remote-url.ts'
export { escapeIgnorePattern, extensionPattern, ignorePatternsForFile, ignorePatternForDir } from './ignore-pattern.ts'
export { layoutGraph, graphWidth } from './git-graph.ts'
export { authorAvatarUrl, githubUsernameFromNoreply, gravatarUrlFor, isGitHubRemote, md5Hex, parseGitHubRepo, avatarHueFor } from './avatar.ts'
export { buildFullGraph, buildPathD, computeCurrentBranchSet, computeRefAncestorSet, resolveGraphColor } from './graph-plus.ts'
export { commitTextIndent, compactRefs, COMPACT_BADGE_MAX, COMPACT_GRAPH_RATIO, COMPACT_MIN_W, COMPACT_ROW_H, fitCompactGraph, graphMaxUnits, orderCommitRefs, ROW_PADDING_X } from './commit-row-layout.ts'
export { HOVER_CARD_GAP_X, HOVER_CARD_GAP_Y, HOVER_CARD_MARGIN, HOVER_CARD_MAX_HEIGHT_RATIO, HOVER_CARD_MAX_WIDTH, HOVER_CARD_MIN_BELOW, isHoverPointer, placeHoverCard } from './hover-card.ts'
export { gitPanelRemoteOf, queryAs, hasSession } from './rpc.ts'
export { quickFingerprint } from './controller.ts'
export { splitHighlightSpans } from './code-spans.ts'
export { COMPACT_DIFF_MODES, WIDE_DIFF_MODES, diffModeOptions, effectiveDiffMode, diffPaneState } from './diff-detail.ts'
export { DOUBLE_TAP_MS, DOUBLE_TAP_DISTANCE_PX, isDoubleTap } from './double-tap.ts'
export { activateGitTab, isGitTabActive, returnToConversation } from './jump.ts'
