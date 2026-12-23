import { useCallback, useRef, useState } from "react";
import type { Album, Track } from "../shared/types";

/** A song and the album it's on. */
export interface Song {
  album: Album;
  track: Track;
}

export interface QueuedSong extends Song {
  /** The same song can be queued twice, so each place in the queue has its own key. */
  key: number;
}

export interface Queue {
  songs: QueuedSong[];
  /** Where in `songs` we are, or -1 before anything has played. */
  index: number;
}

let lastKey = 0;
const queued = ({ album, track }: Song): QueuedSong => ({ album, track, key: (lastKey += 1) });

/** The songs to play. A ref holds the latest value, for audio events that fire between renders. */
export function useQueue() {
  const latest = useRef<Queue>({ songs: [], index: -1 });
  const [queue, setQueue] = useState(latest.current);

  const change = useCallback((next: Queue) => {
    latest.current = next;
    setQueue(next);
  }, []);

  const current = useCallback(() => latest.current.songs[latest.current.index], []);

  /** Starts a new queue at the given song. */
  const replace = useCallback(
    (songs: Song[], first: Song) => {
      const playable = songs.filter((song) => song.track.playable);
      const index = playable.findIndex((song) => song.track.id === first.track.id);
      if (index >= 0) change({ songs: playable.map(queued), index });
      return index >= 0;
    },
    [change],
  );

  /** Moves to another place in the queue. Returns false if there's nothing there. */
  const moveTo = useCallback(
    (index: number) => {
      if (!latest.current.songs[index]) return false;
      change({ ...latest.current, index });
      return true;
    },
    [change],
  );

  const step = useCallback((by: 1 | -1) => moveTo(latest.current.index + by), [moveTo]);
  const jump = useCallback((key: number) => moveTo(latest.current.songs.findIndex((song) => song.key === key)), [moveTo]);

  const insert = useCallback(
    (song: Song, where: "next" | "last") => {
      const { songs, index } = latest.current;
      const at = where === "next" ? index + 1 : songs.length;
      change({ songs: songs.toSpliced(at, 0, queued(song)), index });
    },
    [change],
  );

  /** Changes only what's still to come. */
  const setUpcoming = useCallback(
    (update: (upcoming: QueuedSong[]) => QueuedSong[]) => {
      const { songs, index } = latest.current;
      change({ songs: [...songs.slice(0, index + 1), ...update(songs.slice(index + 1))], index });
    },
    [change],
  );

  /** Puts back a queue from an earlier visit. */
  const restore = useCallback(
    (earlier: Queue) => {
      lastKey = Math.max(lastKey, ...earlier.songs.map((song) => song.key));
      change(earlier);
    },
    [change],
  );

  return { ...queue, current, replace, step, jump, insert, setUpcoming, restore };
}

/** Swaps the item at `index` with its neighbour. */
export function moveItem<T>(items: T[], index: number, by: 1 | -1): T[] {
  const other = index + by;
  if (index < 0 || other < 0 || other >= items.length) return items;
  return items.with(index, items[other]!).with(other, items[index]!);
}

export function shuffled<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}
