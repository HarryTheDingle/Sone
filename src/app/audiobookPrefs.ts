export interface Bookmark {
  id: string;
  albumId: string;
  trackId: string;
  time: number;
  label: string;
  createdAt: number;
}

const BOOKMARKS_PREFIX = "sone-bookmarks:";
const AUTO_REWIND_KEY = "sone-auto-rewind";
const WIFI_ONLY_KEY = "sone-wifi-only";
const RECENT_SEARCHES_KEY = "sone-recent-searches";

export const AUTO_REWIND_SECONDS = 8;

export function loadBookmarks(albumId: string): Bookmark[] {
  try {
    const raw = localStorage.getItem(`${BOOKMARKS_PREFIX}${albumId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Bookmark[]) : [];
  } catch {
    return [];
  }
}

export function addBookmark(input: Omit<Bookmark, "id" | "createdAt">): Bookmark[] {
  const existing = loadBookmarks(input.albumId);
  const next: Bookmark = {
    ...input,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
  };
  const updated = [next, ...existing].slice(0, 50);
  try {
    localStorage.setItem(`${BOOKMARKS_PREFIX}${input.albumId}`, JSON.stringify(updated));
  } catch {
    // Ignore storage errors.
  }
  return updated;
}

export function removeBookmark(albumId: string, id: string): Bookmark[] {
  const updated = loadBookmarks(albumId).filter((b) => b.id !== id);
  try {
    localStorage.setItem(`${BOOKMARKS_PREFIX}${albumId}`, JSON.stringify(updated));
  } catch {
    // Ignore storage errors.
  }
  return updated;
}

export function getAutoRewind(): boolean {
  try {
    const raw = localStorage.getItem(AUTO_REWIND_KEY);
    return raw === null ? true : raw === "1";
  } catch {
    return true;
  }
}

export function setAutoRewind(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_REWIND_KEY, enabled ? "1" : "0");
  } catch {
    // Ignore storage errors.
  }
}

export function resumeTimeWithRewind(time: number): number {
  if (time <= 0) return 0;
  return getAutoRewind() ? Math.max(0, time - AUTO_REWIND_SECONDS) : time;
}

export function getWifiOnlyDownloads(): boolean {
  try {
    return localStorage.getItem(WIFI_ONLY_KEY) === "1";
  } catch {
    return false;
  }
}

export function setWifiOnlyDownloads(enabled: boolean): void {
  try {
    localStorage.setItem(WIFI_ONLY_KEY, enabled ? "1" : "0");
  } catch {
    // Ignore storage errors.
  }
}

export function isOnCellular(): boolean {
  const conn = (navigator as Navigator & { connection?: { type?: string } }).connection;
  return conn?.type === "cellular";
}

export function loadRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as string[]).filter((s) => typeof s === "string" && s.trim()) : [];
  } catch {
    return [];
  }
}

export function saveRecentSearch(query: string): string[] {
  const clean = query.trim();
  if (clean.length < 2) return loadRecentSearches();
  const prev = loadRecentSearches().filter((q) => q.toLowerCase() !== clean.toLowerCase());
  const next = [clean, ...prev].slice(0, 8);
  try {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors.
  }
  return next;
}

export function clearRecentSearches(): void {
  try {
    localStorage.removeItem(RECENT_SEARCHES_KEY);
  } catch {
    // Ignore storage errors.
  }
}
