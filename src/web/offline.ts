import type { Album } from "../shared/types";

const CACHE_NAME = "debridspot-offline-v1";
const OFFLINE_INDEX_KEY = "debridspot.offline.albums";
const PROGRESS_PREFIX = "debridspot.progress.";

export interface BookProgress {
  trackId: string;
  time: number;
  updatedAt: number;
}

export function supportsOfflineStorage(): boolean {
  return typeof window !== "undefined" && "caches" in window;
}

function readOfflineIndex(): Record<string, string[]> {
  try {
    return JSON.parse(localStorage.getItem(OFFLINE_INDEX_KEY) || "{}") as Record<string, string[]>;
  } catch {
    return {};
  }
}

function writeOfflineIndex(index: Record<string, string[]>): void {
  try {
    localStorage.setItem(OFFLINE_INDEX_KEY, JSON.stringify(index));
  } catch {
    // Ignore storage quota errors on metadata.
  }
}

export function isAlbumSavedOffline(albumId: string): boolean {
  return Boolean(readOfflineIndex()[albumId]?.length);
}

export function getOfflineAlbumIds(): Set<string> {
  return new Set(Object.keys(readOfflineIndex()));
}

/**
 * Downloads all playable tracks of an album/audiobook into the browser's local Cache Storage
 * so they play locally on mobile & PC without needing a network connection.
 */
export async function saveAlbumOffline(
  album: Album,
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  if (!supportsOfflineStorage()) {
    throw new Error("Offline storage isn't supported in this browser.");
  }
  const cache = await caches.open(CACHE_NAME);
  const playable = album.tracks.filter((t) => t.playable);
  const savedUrls: string[] = [];

  for (let i = 0; i < playable.length; i += 1) {
    const track = playable[i]!;
    const response = await fetch(track.url, { redirect: "follow" });
    if (!response.ok) throw new Error(`Couldn't download “${track.title}”.`);
    await cache.put(track.url, response.clone());
    savedUrls.push(track.url);
    onProgress?.(i + 1, playable.length);
  }

  const index = readOfflineIndex();
  index[album.id] = savedUrls;
  writeOfflineIndex(index);
  return savedUrls.length;
}

export async function removeAlbumOffline(albumId: string): Promise<void> {
  const index = readOfflineIndex();
  const urls = index[albumId] ?? [];
  if (supportsOfflineStorage() && urls.length > 0) {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(urls.map((url) => cache.delete(url)));
  }
  delete index[albumId];
  writeOfflineIndex(index);
}

/**
 * Returns a local blob: URL if the track was saved offline, or null to stream normally.
 */
export async function getOfflineObjectUrl(trackUrl: string): Promise<string | null> {
  if (!supportsOfflineStorage()) return null;
  try {
    const cache = await caches.open(CACHE_NAME);
    const match = await cache.match(trackUrl);
    if (!match) return null;
    const blob = await match.blob();
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export function saveBookProgress(albumId: string, trackId: string, time: number): void {
  try {
    const data: BookProgress = { trackId, time: Math.floor(time), updatedAt: Date.now() };
    localStorage.setItem(PROGRESS_PREFIX + albumId, JSON.stringify(data));
  } catch {
    // Ignore private-mode storage errors.
  }
}

export function getBookProgress(albumId: string): BookProgress | null {
  try {
    const raw = localStorage.getItem(PROGRESS_PREFIX + albumId);
    return raw ? (JSON.parse(raw) as BookProgress) : null;
  } catch {
    return null;
  }
}
