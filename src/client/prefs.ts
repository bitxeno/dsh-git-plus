/**
 * Persisted dialog checkboxes: one global preference set in localStorage,
 * matching the sidebar/resizable prefs. Toggling a checkbox writes the choice
 * back immediately; the next open of the dialog restores it. Storage failures
 * (or a corrupt stored value) fall back to the caller's default so the dialog
 * always opens.
 */
import { useState } from 'react'

const SYNC_PREFS_KEY = 'gp.plus.syncPrefs'

export interface SyncPrefs {
  readonly fetchAll?: boolean
  readonly pullRebase?: boolean
  readonly pullAutostash?: boolean
  readonly pushSetUpstream?: boolean
  readonly pushTags?: boolean
  readonly createTagPush?: boolean
}

function readSyncPrefs(): SyncPrefs {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(SYNC_PREFS_KEY) : null
    if (raw === null) return {}
    const parsed: unknown = JSON.parse(raw)
    return typeof parsed === 'object' && parsed !== null ? (parsed as SyncPrefs) : {}
  } catch {
    return {}
  }
}

function writeSyncPrefs(prefs: SyncPrefs): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(SYNC_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    /* storage unavailable — checkboxes just won't persist */
  }
}

/** A persisted checkbox: initial value from prefs (or `fallback`), and a
 *  setter that writes the choice back immediately on toggle. */
export function usePersistedCheckbox(
  key: keyof SyncPrefs,
  fallback: boolean,
): [boolean, (next: boolean | ((prev: boolean) => boolean)) => void] {
  const [value, setValue] = useState<boolean>(() => readSyncPrefs()[key] ?? fallback)
  const set = (next: boolean | ((prev: boolean) => boolean)): void => {
    setValue((prev) => {
      const resolved = typeof next === 'function' ? next(prev) : next
      writeSyncPrefs({ ...readSyncPrefs(), [key]: resolved })
      return resolved
    })
  }
  return [value, set]
}
