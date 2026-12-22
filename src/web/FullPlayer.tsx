import { useEffect, useState } from "react";
import {
  HeartFullIcon,
  HeartIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PreviousIcon,
  QueueIcon,
} from "./icons";
import { Sleeve } from "./Sleeve";
import { activeChapterIndex, formatTime, useChapters } from "./useChapters";
import { useShared } from "./usePersonal";
import type { Player } from "./usePlayer";
import { albumLink } from "./useRoute";

const SPEEDS = [1, 1.25, 1.5, 1.75, 2];

interface Props {
  player: Player;
  onClose(): void;
}

export function FullPlayer({ player, onClose }: Props) {
  const { personal } = useShared();
  const { album, track } = player;
  const [showChapters, setShowChapters] = useState(false);
  const { chapters, loading: chaptersLoading } = useChapters(track);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!album || !track) return null;

  const isAudiobook = album.kind === "audiobook";
  const liked = (personal.favourites ?? []).includes(track.id);
  const duration = player.duration || 0;
  const time = Math.min(player.time, duration || player.time);
  const done = duration > 0 ? (time / duration) * 100 : 0;
  const remaining = duration > 0 ? Math.max(0, duration - time) : 0;

  const backStep = isAudiobook ? 15 : 10;
  const fwdStep = isAudiobook ? 30 : 10;
  const currentChapterIdx = chapters.length > 0 ? activeChapterIndex(chapters, time) : -1;
  const currentChapter = currentChapterIdx >= 0 ? chapters[currentChapterIdx] : null;
  const hasMultiPartTracks = isAudiobook && album.tracks.length > 1;
  const hasChapters = chapters.length > 0 || hasMultiPartTracks;

  const songs = album.tracks.map((t) => ({ album, track: t }));

  function jumpBack() {
    player.seek(Math.max(0, time - backStep));
  }

  function jumpForward() {
    const max = duration > 0 ? duration : time + fwdStep;
    player.seek(Math.min(max, time + fwdStep));
  }

  return (
    <div className="full-player" role="dialog" aria-modal="true" aria-label="Now playing">
      <header className="fp-header">
        <button type="button" className="icon" onClick={onClose} aria-label="Close full-screen player">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
        <a href={albumLink(album.id)} className="fp-context" onClick={onClose}>
          <span className="eyebrow">{isAudiobook ? "Playing Audiobook" : "Playing from Album"}</span>
          <strong>{album.title}</strong>
        </a>
        <a href="#queue" className="icon" aria-label="Queue" onClick={onClose}>
          <QueueIcon />
        </a>
      </header>

      <div className="fp-body">
        <div className="fp-art">
          <Sleeve key={album.id} album={album} />
        </div>

        <div className="fp-meta">
          <div className="fp-titles">
            <h1>{track.title}</h1>
            <p>
              {currentChapter ? `${currentChapter.title} · ` : ""}
              {album.artist ?? album.title}
            </p>
            {player.error && <p className="fp-error" role="alert">{player.error}</p>}
          </div>
          <button
            type="button"
            className="icon favourite"
            aria-pressed={liked}
            aria-label={liked ? "Remove from Liked Songs" : "Save to Liked Songs"}
            onClick={() => personal.toggleFavourite({ album, track })}
          >
            {liked ? <HeartFullIcon /> : <HeartIcon />}
          </button>
        </div>

        <div className="fp-scrub">
          <input
            type="range"
            min={0}
            max={duration || 1}
            step={1}
            value={Math.min(time, duration || 1)}
            disabled={!duration}
            onChange={(event) => player.seek(Number(event.target.value))}
            aria-label="Seek position"
            aria-valuetext={`${formatTime(time)} of ${formatTime(duration)}`}
            style={{ "--done": `${done}%` } as React.CSSProperties}
          />
          <div className="fp-times">
            <span>{formatTime(time)}</span>
            <span>{duration > 0 ? `-${formatTime(remaining)}` : formatTime(duration)}</span>
          </div>
        </div>

        <div className="fp-controls">
          <button type="button" className="icon" onClick={player.previous} aria-label="Previous track">
            <PreviousIcon />
          </button>
          <button type="button" className="fp-skip" onClick={jumpBack} aria-label={`Back ${backStep} seconds`}>
            -{backStep}s
          </button>
          <button
            type="button"
            className="fp-play"
            onClick={player.toggle}
            aria-label={player.playing ? "Pause" : "Play"}
          >
            {player.playing ? <PauseIcon /> : <PlayIcon />}
          </button>
          <button type="button" className="fp-skip" onClick={jumpForward} aria-label={`Forward ${fwdStep} seconds`}>
            +{fwdStep}s
          </button>
          <button
            type="button"
            className="icon"
            onClick={player.next}
            disabled={player.upcoming.length === 0}
            aria-label="Next track"
          >
            <NextIcon />
          </button>
        </div>

        <div className="fp-extras">
          {isAudiobook && (
            <div className="fp-speeds" role="group" aria-label="Playback speed">
              {SPEEDS.map((rate) => (
                <button
                  key={rate}
                  type="button"
                  className="pill-chip"
                  aria-pressed={player.playbackRate === rate}
                  onClick={() => player.setPlaybackRate(rate)}
                >
                  {rate}×
                </button>
              ))}
            </div>
          )}

          {(hasChapters || chaptersLoading) && (
            <button
              type="button"
              className="secondary fp-chapters-btn"
              aria-expanded={showChapters}
              onClick={() => setShowChapters((v) => !v)}
            >
              {chaptersLoading
                ? "Loading chapters…"
                : showChapters
                  ? "Hide Chapters"
                  : `Chapters (${chapters.length > 0 ? chapters.length : album.tracks.length})`}
            </button>
          )}
        </div>

        {showChapters && hasChapters && (
          <div className="fp-chapters">
            <h2>Chapters</h2>
            <ol className="fp-chapter-list">
              {chapters.length > 0
                ? chapters.map((ch, idx) => (
                    <li key={`${ch.startTime}-${idx}`}>
                      <button
                        type="button"
                        className="fp-chapter-row"
                        aria-current={idx === currentChapterIdx || undefined}
                        onClick={() => player.seek(ch.startTime)}
                      >
                        <span className="track-number">{idx + 1}</span>
                        <span className="track-title">{ch.title}</span>
                        <span className="track-duration">{formatTime(ch.startTime)}</span>
                      </button>
                    </li>
                  ))
                : songs.map((song, idx) => (
                    <li key={song.track.id}>
                      <button
                        type="button"
                        className="fp-chapter-row"
                        disabled={!song.track.playable}
                        aria-current={song.track.id === track.id || undefined}
                        onClick={() => player.play(songs, song, albumLink(album.id))}
                      >
                        <span className="track-number">{song.track.number ?? idx + 1}</span>
                        <span className="track-title">{song.track.title}</span>
                        <span className="track-duration">{song.track.format}</span>
                      </button>
                    </li>
                  ))}
            </ol>
          </div>
        )}
      </div>
    </div>
  );
}
