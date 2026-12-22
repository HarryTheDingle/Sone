import { useState } from "react";
import { FullPlayer } from "./FullPlayer";
import {
  HeartFullIcon,
  HeartIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PreviousIcon,
  QueueIcon,
  VolumeIcon,
} from "./icons";
import { Sleeve } from "./Sleeve";
import { formatTime } from "./useChapters";
import { useShared } from "./usePersonal";
import type { Player } from "./usePlayer";

export function PlayerBar({ player }: { player: Player }) {
  const { personal } = useShared();
  const [expanded, setExpanded] = useState(false);
  const { album, track } = player;
  if (!album || !track) return null;
  const done = player.duration ? (player.time / player.duration) * 100 : 0;
  const liked = (personal.favourites ?? []).includes(track.id);

  return (
    <>
      <section
        className="player"
        aria-label="Player"
        onClick={(event) => {
          if ((event.target as HTMLElement).closest("button, a, input")) return;
          setExpanded(true);
        }}
      >
        <div className="player-mini-progress" style={{ width: `${done}%` }} aria-hidden="true" />
        <div className="player-left">
          <button
            type="button"
            className="player-track"
            onClick={() => setExpanded(true)}
            aria-label="Open full-screen player"
          >
            <Sleeve key={album.id} album={album} />
            <span className="player-names">
              <strong>{track.title}</strong>
              <span role="status">
                {player.error ?? (player.loading && player.playing ? "Loading…" : (album.artist ?? album.title))}
              </span>
            </span>
          </button>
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

        <div className="player-center">
          <div className="player-buttons">
            <button className="icon" onClick={player.previous} aria-label="Previous track">
              <PreviousIcon />
            </button>
            <button className="icon play" onClick={player.toggle} aria-label={player.playing ? "Pause" : "Play"}>
              {player.playing ? <PauseIcon /> : <PlayIcon />}
            </button>
            <button className="icon" onClick={player.next} disabled={player.upcoming.length === 0} aria-label="Next track">
              <NextIcon />
            </button>
          </div>
          <div className="player-seek">
            <span>{formatTime(player.time)}</span>
            <input
              type="range"
              min={0}
              max={player.duration || 1}
              step={1}
              value={Math.min(player.time, player.duration || 1)}
              disabled={!player.duration}
              onChange={(event) => player.seek(Number(event.target.value))}
              aria-label="Position in track"
              aria-valuetext={`${formatTime(player.time)} of ${formatTime(player.duration)}`}
              style={{ "--done": `${done}%` } as React.CSSProperties}
            />
            <span>{formatTime(player.duration)}</span>
          </div>
        </div>

        <div className="player-right">
          {album.kind === "audiobook" && (
            <button
              type="button"
              className="pill-chip"
              title="Playback speed"
              onClick={() => {
                const speeds = [1, 1.25, 1.5, 1.75, 2];
                const next = speeds[(speeds.indexOf(player.playbackRate) + 1) % speeds.length] ?? 1;
                player.setPlaybackRate(next);
              }}
            >
              {player.playbackRate}×
            </button>
          )}
          <a className="icon" href="#queue" aria-label="Queue" title="Queue">
            <QueueIcon />
          </a>
          <div className="player-volume">
            <VolumeIcon />
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={player.volume}
              onChange={(event) => player.setVolume(Number(event.target.value))}
              aria-label="Volume"
              style={{ "--done": `${player.volume * 100}%` } as React.CSSProperties}
            />
          </div>
          <button
            type="button"
            className="icon"
            onClick={() => setExpanded(true)}
            aria-label="Expand player"
            title="Full-screen player"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m18 15-6-6-6 6" />
            </svg>
          </button>
        </div>
      </section>
      {expanded && <FullPlayer player={player} onClose={() => setExpanded(false)} />}
    </>
  );
}
