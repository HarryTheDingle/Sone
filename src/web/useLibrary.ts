import { useCallback, useEffect, useState } from "react";
import { applyDetails, type AlbumDetails } from "../shared/details";
import type { Album, Library } from "../shared/types";

/** MusicBrainz allows about one lookup a second. */
const LOOKUP_GAP = 1100;
/** It often turns searches away for a moment when busy, so failures are expected. */
const BUSY_GAP = 3000;
const MAX_FAILURES_IN_A_ROW = 12;

export type LibraryScope = "mine" | "all";
const SCOPE_KEY = "debridspot.library.scope";

function readScope(): LibraryScope {
  try {
    return localStorage.getItem(SCOPE_KEY) === "all" ? "all" : "mine";
  } catch {
    return "mine";
  }
}

export function useLibrary() {
  const [scope, setScopeState] = useState<LibraryScope>(readScope);
  const [albums, setAlbums] = useState<Album[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // Changes with each load, so lookups restart from the latest list.
  const [loaded, setLoaded] = useState<Album[] | null>(null);

  const setScope = useCallback((next: LibraryScope) => {
    setScopeState(next);
    try {
      localStorage.setItem(SCOPE_KEY, next);
    } catch {
      // Ignore storage failures in private browsing.
    }
  }, []);

  const load = useCallback(
    async (fresh: boolean) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (fresh) params.set("fresh", "1");
        if (scope === "all") params.set("scope", "all");
        const query = params.toString();
        const library = await request<Library>(`/api/library${query ? `?${query}` : ""}`);
        setAlbums(library.albums);
        setLoaded(library.albums);
      } catch (cause) {
        setError(messageFrom(cause, "Couldn't load your music."));
      } finally {
        setLoading(false);
      }
    },
    [scope],
  );

  useEffect(() => void load(false), [load]);

  useEffect(() => {
    let stopped = false;
    async function lookUpNewAlbums() {
      const queue = loaded?.filter((album) => album.needsLookup) ?? [];
      let failures = 0;
      for (let album = queue.shift(); album; album = queue.shift()) {
        const { id, title, artist, kind } = album;
        try {
          const details = await request<AlbumDetails>("/api/albums/lookup", "POST", {
            id,
            title,
            artist,
            mediaKind: kind,
          });
          if (stopped) return;
          setAlbums((now) => now?.map((a) => (a.id === id && a.needsLookup ? applyDetails(a, details) : a)) ?? null);
          failures = 0;
        } catch {
          // Lookups are a bonus. Any left over are tried the next time the app opens.
          failures += 1;
          if (failures === MAX_FAILURES_IN_A_ROW) return;
          queue.push(album);
        }
        const gap = failures ? BUSY_GAP * Math.min(failures, 5) : LOOKUP_GAP;
        await new Promise((resolve) => setTimeout(resolve, gap));
        if (stopped) return;
      }
    }
    void lookUpNewAlbums();
    return () => {
      stopped = true;
    };
  }, [loaded]);

  return { albums, error, loading, reload: load, scope, setScope };
}

export async function request<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    ...(body !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (response.status === 204) return undefined as T;
  const result = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new RequestError(result.error);
  return result;
}

class RequestError extends Error {}

/** Anything the server didn't explain is a network failure or an expired sign-in. */
export function messageFrom(cause: unknown, fallback: string): string {
  if (cause instanceof RequestError && cause.message) return cause.message;
  return `${fallback} Check your connection, or reload the page to sign in again.`;
}
