import { useCallback, useEffect, useRef, useState } from "react";
import type { Album, Track } from "../shared/types";
import { getOfflineObjectUrl, saveBookProgress } from "./offline";
import { moveItem, useQueue, type QueuedSong, type Song } from "./useQueue";

export interface Player {
  album: Album | null;
  track: Track | null;
  playing: boolean;
  loading: boolean;
  error: string | null;
  time: number;
  duration: number;
  /** Changes each time a song starts, even if it's the same song again. */
  playId: number;
  /** Address of the page the queue was started from. */
  source: string | null;
  upcoming: QueuedSong[];
  /** Replaces the queue with these songs and starts at `first`. */
  play(songs: Song[], first: Song, source: string, startAt?: number): void;
  playNext(song: Song): void;
  addToQueue(song: Song): void;
  jump(key: number): void;
  moveUpcoming(key: number, by: 1 | -1): void;
  removeUpcoming(key: number): void;
  clearUpcoming(): void;
  toggle(): void;
  resume(): void;
  pause(): void;
  next(): void;
  previous(): void;
  seek(seconds: number): void;
  volume: number;
  setVolume(level: number): void;
  playbackRate: number;
  setPlaybackRate(rate: number): void;
}

export function usePlayer(): Player {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const retried = useRef(false);
  const queue = useQueue();
  const { current, step } = queue;
  const [playId, setPlayId] = useState(0);
  const [source, setSource] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(1);
  const [playbackRate, setPlaybackRateState] = useState(1);
  const rateRef = useRef(1);

  // A rejected play() is either an interrupted load or a failure the error event reports.
  const start = (audio: HTMLAudioElement) => void audio.play().catch(() => {});

  /** Plays wherever the queue is now, from the beginning (or an optional resume timestamp). */
  const playCurrent = useCallback(
    (startAt?: number) => {
      const audio = audioRef.current;
      const song = current();
      if (!audio || !song) return;
      retried.current = false;
      setPlayId((id) => id + 1);
      setError(null);
      setTime(startAt ?? 0);
      setDuration(0);

      void (async () => {
        const localUrl = await getOfflineObjectUrl(song.track.url);
        if (current()?.track.id !== song.track.id) {
          if (localUrl) URL.revokeObjectURL(localUrl);
          return;
        }
        if (blobUrlRef.current) {
          URL.revokeObjectURL(blobUrlRef.current);
          blobUrlRef.current = null;
        }
        if (localUrl) blobUrlRef.current = localUrl;
        audio.src = localUrl ?? song.track.url;
        audio.playbackRate = rateRef.current;
        if (startAt && startAt > 0) audio.currentTime = startAt;
        start(audio);
      })();
    },
    [current],
  );

  const go = useCallback(
    (by: 1 | -1) => {
      const moved = step(by);
      if (moved) playCurrent();
      return moved;
    },
    [step, playCurrent],
  );

  useEffect(() => {
    const audio = new Audio();
    audioRef.current = audio;
    const on = (type: string, handler: () => void) => audio.addEventListener(type, handler);

    on("play", () => setPlaying(true));
    on("pause", () => setPlaying(false));
    on("loadstart", () => setLoading(true));
    on("waiting", () => setLoading(true));
    on("canplay", () => setLoading(false));
    on("playing", () => {
      setLoading(false);
      retried.current = false;
    });
    on("timeupdate", () => {
      setTime(audio.currentTime);
      const song = current();
      if (song?.album.kind === "audiobook" && audio.currentTime > 3) {
        saveBookProgress(song.album.id, song.track.id, audio.currentTime);
      }
    });
    on("durationchange", () => setDuration(Number.isFinite(audio.duration) ? audio.duration : 0));
    on("ended", () => void go(1));
    on("error", () => {
      const track = current()?.track;
      if (!track || !audio.src) return;
      // After a long pause the temporary link may have expired, so ask for a new one once.
      if (!retried.current) {
        retried.current = true;
        const resumeAt = audio.currentTime;
        audio.src = `${track.url}${track.url.includes("?") ? "&" : "?"}retry=${Date.now()}`;
        audio.currentTime = resumeAt;
        start(audio);
        return;
      }
      setLoading(false);
      setPlaying(false);
      setError(`Couldn't play ${track.title}. Try again, or choose another track.`);
    });

    return () => {
      audio.pause();
      audio.removeAttribute("src");
      audioRef.current = null;
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };
  }, [current, go]);

  const now = queue.songs[queue.index];

  function add(song: Song, where: "next" | "last") {
    queue.insert(song, where);
    if (!now) go(1);
  }

  return {
    album: now?.album ?? null,
    track: now?.track ?? null,
    playing,
    loading,
    error,
    time,
    duration,
    playId,
    source,
    upcoming: queue.songs.slice(queue.index + 1),
    play(songs, first, from, startAt) {
      if (!queue.replace(songs, first)) return;
      setSource(from);
      playCurrent(startAt);
    },
    playNext: (song) => add(song, "next"),
    addToQueue: (song) => add(song, "last"),
    jump(key) {
      if (queue.jump(key)) playCurrent();
    },
    moveUpcoming: (key, by) => queue.setUpcoming((songs) => moveItem(songs, songs.findIndex((s) => s.key === key), by)),
    removeUpcoming: (key) => queue.setUpcoming((songs) => songs.filter((song) => song.key !== key)),
    clearUpcoming: () => queue.setUpcoming(() => []),
    toggle() {
      const audio = audioRef.current;
      if (!audio || !now) return;
      if (error) playCurrent();
      else if (audio.paused) start(audio);
      else audio.pause();
    },
    resume() {
      const audio = audioRef.current;
      if (!audio || !now) return;
      if (error) playCurrent();
      else if (audio.paused) start(audio);
    },
    pause() {
      audioRef.current?.pause();
    },
    next: () => void go(1),
    previous() {
      const audio = audioRef.current;
      if (!audio) return;
      // Like most players: restart the track first, then go back one.
      if (audio.currentTime > 3 || !go(-1)) audio.currentTime = 0;
    },
    seek(seconds) {
      if (audioRef.current) audioRef.current.currentTime = seconds;
      setTime(seconds);
    },
    volume,
    setVolume(level) {
      const clamped = Math.max(0, Math.min(1, level));
      if (audioRef.current) audioRef.current.volume = clamped;
      setVolumeState(clamped);
    },
    playbackRate,
    setPlaybackRate(rate) {
      rateRef.current = rate;
      if (audioRef.current) audioRef.current.playbackRate = rate;
      setPlaybackRateState(rate);
    },
  };
}
