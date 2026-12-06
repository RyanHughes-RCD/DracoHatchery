// Persists the save in IndexedDB, falling back to localStorage if IndexedDB is unavailable.
import { get, set, del } from "idb-keyval";

const KEY = "dracohatchery-save";

export async function readSave(): Promise<unknown | null> {
  try {
    const v = await get(KEY);
    if (v != null) return v;
  } catch {
    /* fall through to localStorage */
  }
  try {
    const s = localStorage.getItem(KEY);
    return s ? JSON.parse(s) : null;
  } catch {
    return null;
  }
}

export async function writeSave(state: unknown): Promise<void> {
  try {
    await set(KEY, state);
    return;
  } catch {
    /* fall back */
  }
  localStorage.setItem(KEY, JSON.stringify(state));
}

export async function deleteSave(): Promise<void> {
  try {
    await del(KEY);
  } catch {
    /* ignore */
  }
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** Keep a save we couldn't read under a separate key, so a bug never silently destroys progress. */
export async function backupUnreadable(raw: unknown): Promise<void> {
  try {
    await set(`${KEY}-unreadable-${Date.now()}`, raw);
  } catch {
    /* nothing else we can do */
  }
}
