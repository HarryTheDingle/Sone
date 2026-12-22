import { useEffect, useState } from "react";
import type { Chapter, Track } from "../shared/types";
import { request } from "./useLibrary";

const chapterCache = new Map<string, Chapter[]>();
const FILE_URL_RE = /^\/api\/files\/(torrents|webdl|usenet)\/(\d+)\/(\d+)$/;

/** Returns the chapters endpoint for a TorBox M4B/M4A track, or null if unsupported. */
export function chaptersUrlFor(track: Track | null | undefined): string | null {
  if (!track) return null;
  const fmt = track.format.toUpperCase();
  if (fmt !== "M4B" && fmt !== "M4A") return null;
  const match = track.url.match(FILE_URL_RE);
  if (!match) return null;
  return `/api/chapters/${match[1]}/${match[2]}/${match[3]}`;
}

/** Fetches and caches embedded MP4/M4B chapters for the given track. */
export function useChapters(track: Track | null | undefined): { chapters: Chapter[]; loading: boolean } {
  const url = chaptersUrlFor(track);
  const [chapters, setChapters] = useState<Chapter[]>(() => (url ? chapterCache.get(url) ?? [] : []));
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!url) {
      setChapters([]);
      setLoading(false);
      return;
    }
    const cached = chapterCache.get(url);
    if (cached) {
      setChapters(cached);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    request<{ chapters: Chapter[] }>(url)
      .then((res) => {
        const list = Array.isArray(res.chapters) ? res.chapters : [];
        chapterCache.set(url, list);
        if (!cancelled) setChapters(list);
      })
      .catch(() => {
        if (!cancelled) setChapters([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  return { chapters, loading };
}

/** Returns the index of the active chapter for the given playback timestamp. */
export function activeChapterIndex(chapters: Chapter[], time: number): number {
  let active = 0;
  for (let i = 0; i < chapters.length; i++) {
    if (chapters[i]!.startTime <= time + 0.5) active = i;
    else break;
  }
  return active;
}

export function formatTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(whole / 3600);
  const mins = Math.floor((whole % 3600) / 60);
  const secs = whole % 60;
  return hrs > 0
    ? `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
    : `${mins}:${String(secs).padStart(2, "0")}`;
}
