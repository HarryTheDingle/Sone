import { useEffect, useRef } from "react";
import type { Player } from "./usePlayer";

/** A song counts as played after this many seconds, or half of a shorter song. */
const COUNTS_AFTER = 30;
/** Bigger jumps between time updates are seeks, not listening. */
const MAX_STEP = 5;

interface Listen {
  id: string;
  playId: number;
  trackId: string;
  seconds: number;
  saved: number;
  counts: boolean;
}

/** Records how long each song is listened to, and syncs audiobook resume positions per profile. */
export function useListening(
  { playId, album, track, time, duration, playing }: Player,
  onBookProgress?: (albumId: string, trackId: string, time: number, duration: number) => void,
) {
  const listen = useRef<Listen | null>(null);
  const lastTime = useRef(0);
  const lastProgressSync = useRef<{ key: string; at: number; time: number }>({ key: "", at: 0, time: 0 });
  const latestBook = useRef<{ albumId: string; trackId: string; time: number; duration: number } | null>(null);

  useEffect(() => {
    if (!track) return;
    if (listen.current?.playId !== playId) {
      save(listen.current);
      listen.current = { id: crypto.randomUUID(), playId, trackId: track.id, seconds: 0, saved: 0, counts: false };
      lastTime.current = 0;
    }
    const now = listen.current!;
    const step = time - lastTime.current;
    lastTime.current = time;
    if (step > 0 && step < MAX_STEP) now.seconds += step;
    if (!now.counts && duration > 0 && now.seconds >= Math.min(COUNTS_AFTER, duration / 2)) {
      now.counts = true;
      save(now);
    }

    if (album?.kind === "audiobook" && time >= 2) {
      latestBook.current = { albumId: album.id, trackId: track.id, time, duration };
      const key = `${album.id}:${track.id}`;
      const nowMs = Date.now();
      const prev = lastProgressSync.current;
      if (prev.key !== key || nowMs - prev.at >= 12_000 || Math.abs(time - prev.time) >= 15) {
        lastProgressSync.current = { key, at: nowMs, time };
        onBookProgress?.(album.id, track.id, time, duration);
      }
    } else if (!album || album.kind !== "audiobook") {
      latestBook.current = null;
    }
  }, [playId, album, track, time, duration, onBookProgress]);

  useEffect(() => {
    if (!playing) {
      save(listen.current);
      const b = latestBook.current;
      if (b) onBookProgress?.(b.albumId, b.trackId, b.time, b.duration);
    }
  }, [playing, onBookProgress]);

  useEffect(() => {
    const leave = () => {
      save(listen.current);
      const b = latestBook.current;
      if (b) onBookProgress?.(b.albumId, b.trackId, b.time, b.duration);
    };
    addEventListener("pagehide", leave);
    return () => removeEventListener("pagehide", leave);
  }, [onBookProgress]);
}

function save(listen: Listen | null) {
  if (!listen?.counts || listen.saved === listen.seconds) return;
  listen.saved = listen.seconds;
  // Stats aren't worth interrupting music for, so a failure is left alone.
  void fetch(`/api/me/plays/${listen.id}`, {
    method: "PUT",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ trackId: listen.trackId, seconds: listen.seconds }),
  }).catch(() => {});
}
