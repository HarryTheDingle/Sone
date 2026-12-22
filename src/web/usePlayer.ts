import { useCallback, useEffect, useRef, useState } from "react";
import type { Album, Track } from "../shared/types";

export interface Player {
  album: Album | null;
  track: Track | null;
  playing: boolean;
  loading: boolean;
  error: string | null;
  time: number;
  duration: number;
  hasNext: boolean;
  play(album: Album, track: Track): void;
  toggle(): void;
  next(): void;
  previous(): void;
  seek(seconds: number): void;
}

export function usePlayer(): Player {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const current = useRef<{ album: Album; track: Track } | null>(null);
  const retried = useRef(false);
  const [now, setNow] = useState<{ album: Album; track: Track } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);

  // A rejected play() is either an interrupted load or a failure the error event reports.
  const start = (audio: HTMLAudioElement) => void audio.play().catch(() => {});

  const play = useCallback((album: Album, track: Track) => {
    const audio = audioRef.current;
    if (!audio) return;
    current.current = { album, track };
    retried.current = false;
    setNow(current.current);
    setError(null);
    setTime(0);
    setDuration(0);
    audio.src = track.url;
    start(audio);
  }, []);

  const step = useCallback(
    (by: 1 | -1) => {
      if (!current.current) return false;
      const { album, track } = current.current;
      const target = neighbour(album, track, by);
      if (target) play(album, target);
      return target !== undefined;
    },
    [play],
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
    on("timeupdate", () => setTime(audio.currentTime));
    on("durationchange", () => setDuration(Number.isFinite(audio.duration) ? audio.duration : 0));
    on("ended", () => void step(1));
    on("error", () => {
      if (!current.current) return;
      const { track } = current.current;
      // After a long pause the temporary link may have expired, so ask for a new one once.
      if (!retried.current) {
        retried.current = true;
        const resumeAt = audio.currentTime;
        audio.src = `${track.url}?retry=${Date.now()}`;
        audio.currentTime = resumeAt;
        start(audio);
        return;
      }
      setLoading(false);
      setPlaying(false);
      setError(`Couldn't play ${track.title}. Try again, or choose another track.`);
    });

    return () => {
      current.current = null;
      audio.pause();
      audio.removeAttribute("src");
      audioRef.current = null;
    };
  }, [step]);

  return {
    album: now?.album ?? null,
    track: now?.track ?? null,
    playing,
    loading,
    error,
    time,
    duration,
    hasNext: now ? neighbour(now.album, now.track, 1) !== undefined : false,
    play,
    toggle() {
      const audio = audioRef.current;
      if (!audio || !current.current) return;
      if (error) play(current.current.album, current.current.track);
      else if (audio.paused) start(audio);
      else audio.pause();
    },
    next: () => void step(1),
    previous() {
      const audio = audioRef.current;
      if (!audio) return;
      // Like most players: restart the track first, then go back one.
      if (audio.currentTime > 3 || !step(-1)) audio.currentTime = 0;
    },
    seek(seconds) {
      if (audioRef.current) audioRef.current.currentTime = seconds;
      setTime(seconds);
    },
  };
}

function neighbour(album: Album, track: Track, by: 1 | -1): Track | undefined {
  const playable = album.tracks.filter((t) => t.playable);
  return playable[playable.findIndex((t) => t.id === track.id) + by];
}
