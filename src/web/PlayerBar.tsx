import { NextIcon, PauseIcon, PlayIcon, PreviousIcon, QueueIcon } from "./icons";
import { Sleeve } from "./Sleeve";
import type { Player } from "./usePlayer";
import { albumLink } from "./useRoute";

export function PlayerBar({ player }: { player: Player }) {
  const { album, track } = player;
  if (!album || !track) return null;
  const done = player.duration ? (player.time / player.duration) * 100 : 0;

  return (
    <section className="player" aria-label="Player">
      <a className="player-track" href={albumLink(album.id)}>
        <Sleeve key={album.id} album={album} />
        <span className="player-names">
          <strong>{track.title}</strong>
          <span role="status">
            {player.error ?? (player.loading && player.playing ? "Loading…" : (album.artist ?? album.title))}
          </span>
        </span>
      </a>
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
        <a className="icon" href="#queue" aria-label="Queue">
          <QueueIcon />
        </a>
      </div>
      <div className="player-seek">
        <span>{clock(player.time)}</span>
        <input
          type="range"
          min={0}
          max={player.duration || 1}
          step={1}
          value={Math.min(player.time, player.duration || 1)}
          disabled={!player.duration}
          onChange={(event) => player.seek(Number(event.target.value))}
          aria-label="Position in track"
          aria-valuetext={`${clock(player.time)} of ${clock(player.duration)}`}
          style={{ "--done": `${done}%` } as React.CSSProperties}
        />
        <span>{clock(player.duration)}</span>
      </div>
    </section>
  );
}

function clock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
