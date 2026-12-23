import type { EpubBook } from "../shared/types";

const DB_NAME = "sone-epubs";
const STORE = "books";
const OFFSET_PREFIX = "sone-epub-offset:";
const PREFS_KEY = "sone-reader-prefs";

export type ReaderTheme = "dark" | "sepia" | "light";

export interface ReaderPrefs {
  fontSize: number;
  theme: ReaderTheme;
}

const DEFAULT_PREFS: ReaderPrefs = { fontSize: 18, theme: "dark" };

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadCachedBook(albumId: string): Promise<EpubBook | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).get(albumId);
      req.onsuccess = () => resolve((req.result as EpubBook | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveCachedBook(albumId: string, book: EpubBook): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(book, albumId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage quota errors — reader still works in memory.
  }
}

export async function removeCachedBook(albumId: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(albumId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage errors.
  }
}

export async function clearAllCachedBooks(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage errors.
  }
}

export function loadSyncOffset(albumId: string): number {
  try {
    const raw = localStorage.getItem(`${OFFSET_PREFIX}${albumId}`);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) ? Math.max(-0.5, Math.min(0.5, parsed)) : 0;
  } catch {
    return 0;
  }
}

export function saveSyncOffset(albumId: string, offset: number): void {
  try {
    const clamped = Math.max(-0.5, Math.min(0.5, offset));
    localStorage.setItem(`${OFFSET_PREFIX}${albumId}`, String(clamped));
  } catch {
    // Ignore storage errors.
  }
}

export function loadReaderPrefs(): ReaderPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<ReaderPrefs>;
    const fontSize = typeof parsed.fontSize === "number" ? Math.max(14, Math.min(26, parsed.fontSize)) : DEFAULT_PREFS.fontSize;
    const theme: ReaderTheme = parsed.theme === "sepia" || parsed.theme === "light" ? parsed.theme : "dark";
    return { fontSize, theme };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveReaderPrefs(prefs: ReaderPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors.
  }
}
