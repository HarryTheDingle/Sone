import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Album } from "../shared/types";
import { moveItem, shuffled as mixed, useQueue, type QueuedSong, type Song } from "../web/useQueue";
import { artOf } from "./covers";
import { listen, native, type Place, type PlayerState, type QueueItem, type Repeat, type Sleep } from "./native";

export interface PhonePlayer {
  song: QueuedSong | null;
  playing: boolean;
  loading: boolean;
  error: string | null;
  /** What the queue was started from, such as `album/12`. */
  source: string | null;
  upcoming: QueuedSong[];
  rate: number;
  repeat: Repeat;
  isShuffled: boolean;
  sleep: Sleep | null;
  /** How far each audiobook has been listened to on this phone. */
  places: Record<string, Place>;
  play(songs: Song[], first: Song, source: string, startAt?: number): void;
  playShuffled(songs: Song[], source: string): void;
  playNext(song: Song): void;
  addToQueue(song: Song): void;
  jump(key: number): void;
  setUpcoming(change: (songs: QueuedSong[]) => QueuedSong[]): void;
  toggle(): void;
  toggleShuffle(): void;
  next(): void;
  previous(): void;
  seek(time: number): void;
  setRate(rate: number): void;
  setRepeat(mode: Repeat): void;
  setSleep(sleep: { minutes?: number; atTime?: number; atEnd?: boolean }): void;
}

interface Clock {
  time: number;
  duration: number;
}

/** The time moves twice a second, so only what shows it redraws. */
let clock: Clock = { time: 0, duration: 0 };
const watchers = new Set<() => void>();
function setClock(time: number, duration: number) {
  if (clock.time === time && clock.duration === duration) return;
  clock = { time, duration };
  for (const watcher of watchers) watcher();
}
const watchClock = (watcher: () => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};
export const useClock = () => useSyncExternalStore(watchClock, () => clock);
export const clockNow = () => clock;

/** What's written down so the queue is still there after the app is closed. */
interface KeptQueue {
  albums: Record<string, Album>;
  songs: { key: number; albumId: string; trackId: string }[];
  source: string | null;
}

type Status = Pick<PlayerState, "playId" | "playing" | "loading" | "error" | "rate" | "repeat" | "sleep">;
const STOPPED: Status = { playId: 0, playing: false, loading: false, error: null, rate: 1, repeat: "off", sleep: null };

/** Runs the queue, and has the phone play it. */
export function usePhonePlayer(latest: (song: Song) => Song): PhonePlayer {
  const queue = useQueue();
  const { songs, index, current, replace, jump, insert, setUpcoming, restore } = queue;
  const [status, setStatus] = useState<Status>(STOPPED);
  const [places, setPlaces] = useState<Record<string, Place>>({});
  const [source, setSource] = useState<string | null>(null);
  const [isShuffled, setShuffled] = useState(false);
  /** The order the songs were in before they were shuffled. */
  const order = useRef<string[]>([]);
  /** The list the phone has, and where to start if it's getting a new one. */
  const sent = useRef<{ songs: QueuedSong[]; start: { time: number; duration: number; play: boolean } | null }>({ songs, start: null });
  const restored = useRef(false);

  const follow = useCallback(
    (state: PlayerState) => {
      const playing = current();
      // Until the phone has the new queue, it's still talking about the old one.
      if (playing && state.key !== playing.key && !jump(state.key)) return;
      setStatus((now) => {
        const { playId, playing, loading, error, rate, repeat, sleep } = state;
        const next = { playId, playing, loading, error, rate, repeat, sleep };
        return JSON.stringify(now) === JSON.stringify(next) ? now : next;
      });
      if (state.key >= 0) setClock(state.time, state.duration);
      setPlaces((now) => (newest(now) === newest(state.places) ? now : state.places));
    },
    [current, jump],
  );

  useEffect(() => listen(native.addListener("player", follow)), [follow]);

  // Picks up where the app was left.
  useEffect(() => {
    void (async () => {
      const [state, { value }] = await Promise.all([native.state(), native.read({ key: "queue" })]);
      const kept = value ? (JSON.parse(value) as KeptQueue) : null;
      restored.current = true;
      if (kept && !current()) {
        const earlier = kept.songs.flatMap(({ key, albumId, trackId }) => {
          const album = kept.albums[albumId];
          const track = album?.tracks.find((other) => other.id === trackId);
          return album && track ? [{ key, album, track }] : [];
        });
        const isPlaying = state.key >= 0;
        const at = earlier.findIndex((song) => song.key === (isPlaying ? state.key : state.last?.key));
        if (at >= 0) {
          const { time, duration } = isPlaying ? state : state.last!;
          sent.current = { songs: isPlaying ? earlier : [], start: isPlaying ? null : { time, duration, play: false } };
          order.current = earlier.map((song) => song.track.id);
          setSource(kept.source);
          setClock(time, duration);
          restore({ songs: earlier, index: at });
        }
      }
      follow(await native.state());
    })();
  }, [current, restore, follow]);

  // Gives the phone each change to the queue.
  useEffect(() => {
    if (sent.current.songs === songs) return;
    const { start } = sent.current;
    sent.current = { songs, start: null };
    if (start) {
      void native.setQueue({ items: songs.map(toItem), index, ...start });
    } else {
      void native.setUpcoming({ after: songs[index]?.key ?? -1, items: songs.slice(index + 1).map(toItem) });
    }
  }, [songs, index]);

  useEffect(() => {
    if (!restored.current) return;
    const timer = setTimeout(() => {
      const kept: KeptQueue = {
        albums: Object.fromEntries(songs.map(({ album }) => [album.id, album])),
        songs: songs.map(({ key, album, track }) => ({ key, albumId: album.id, trackId: track.id })),
        source,
      };
      void native.write({ key: "queue", value: JSON.stringify(kept) });
    }, 600);
    return () => clearTimeout(timer);
  }, [songs, source]);

  const start = useCallback(
    (list: Song[], first: Song, from: string, time = 0) => {
      sent.current = { ...sent.current, start: { time, duration: 0, play: true } };
      if (!replace(list, first)) return;
      setSource(from);
      setClock(time, 0);
      setStatus((now) => ({ ...now, playing: true, loading: true, error: null }));
    },
    [replace],
  );

  const now = songs[index];
  const add = (song: Song, where: "next" | "last") => {
    if (current()) insert(song, where);
    else actions.play([song], song, "queue");
  };

  const actions = useMemo(
    () => ({
      play(list: Song[], first: Song, from: string, startAt?: number) {
        order.current = list.map((song) => song.track.id);
        setShuffled(false);
        start(list, first, from, startAt);
      },
      playShuffled(list: Song[], from: string) {
        const mix = mixed(list.filter((song) => song.track.playable));
        if (!mix[0]) return;
        order.current = list.map((song) => song.track.id);
        setShuffled(true);
        start(mix, mix[0], from);
      },
      jump: (key: number) => void native.jump({ key }),
      next: () => void native.next(),
      previous: () => void native.previous(),
      seek(time: number) {
        setClock(time, clock.duration);
        void native.seek({ time });
      },
      setRate: (rate: number) => void native.setRate({ rate }),
      setRepeat: (mode: Repeat) => void native.setRepeat({ mode }),
      setSleep: (sleep: { minutes?: number; atTime?: number; atEnd?: boolean }) => void native.setSleep(sleep),
    }),
    [start],
  );

  return {
    ...actions,
    song: now ? { ...latest(now), key: now.key } : null,
    ...status,
    source,
    places,
    isShuffled,
    upcoming: useMemo(() => songs.slice(index + 1).map((song) => ({ ...latest(song), key: song.key })), [songs, index, latest]),
    playNext: (song) => add(song, "next"),
    addToQueue: (song) => add(song, "last"),
    setUpcoming,
    toggle() {
      if (!now) return;
      setStatus((before) => ({ ...before, playing: !before.playing }));
      void (status.playing ? native.pause() : native.play());
    },
    toggleShuffle() {
      const place = ({ track }: QueuedSong) => order.current.indexOf(track.id);
      setUpcoming((upcoming) => (isShuffled ? upcoming.toSorted((a, b) => place(a) - place(b)) : mixed(upcoming)));
      setShuffled(!isShuffled);
    },
  };
}

const newest = (places: Record<string, Place>) => Math.max(0, ...Object.values(places).map((place) => place.updatedAt));

function toItem({ key, album, track }: QueuedSong): QueueItem {
  return {
    key,
    trackId: track.id,
    albumId: album.id,
    title: track.title,
    artist: album.artist ?? "",
    album: album.title,
    isBook: album.kind === "audiobook",
    path: track.url,
    format: track.format,
    art: artOf(album),
  };
}

export { moveItem };
