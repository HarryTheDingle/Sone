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

/** Records how long each song is listened to, for the person's stats. */
export function useListening({ playId, track, time, duration, playing }: Player) {
  const listen = useRef<Listen | null>(null);
  const lastTime = useRef(0);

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
  }, [playId, track, time, duration]);

  useEffect(() => {
    if (!playing) save(listen.current);
  }, [playing]);

  useEffect(() => {
    const leave = () => save(listen.current);
    addEventListener("pagehide", leave);
    return () => removeEventListener("pagehide", leave);
  }, []);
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
