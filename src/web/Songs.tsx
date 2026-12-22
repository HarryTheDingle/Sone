import type { ReactNode } from "react";
import { DownIcon, HeartFullIcon, HeartIcon, MoreIcon, PauseIcon, PlayIcon, RemoveIcon, ShuffleIcon, UpIcon } from "./icons";
import { Sleeve } from "./Sleeve";
import { useShared } from "./usePersonal";
import type { Player } from "./usePlayer";
import { shuffled, type Song } from "./useQueue";

interface SongButtonProps {
  song: Song;
  current?: boolean;
  onPlay(): void;
}

/** A song shown away from its album, with its sleeve and artist. */
export function SongButton({ song: { album, track }, current, onPlay }: SongButtonProps) {
  return (
    <button className="song" disabled={!track.playable} aria-current={current || undefined} onClick={onPlay}>
      <Sleeve key={album.id} album={album} />
      <SongNames title={track.title} detail={[album.artist, album.title].filter(Boolean).join(", ")} />
    </button>
  );
}

export function SongNames({ title, detail }: { title: string; detail: string }) {
  return (
    <span>
      <strong>{title}</strong>
      <span>{detail}</span>
    </span>
  );
}

/** A row with its own buttons at the end. */
export function SongRow({ children, song }: { children: ReactNode; song: Song }) {
  return (
    <div className="row">
      {children}
      {song.track.playable && (
        <>
          <FavouriteButton song={song} />
          <MoreButton song={song} />
        </>
      )}
    </div>
  );
}

export function FavouriteButton({ song }: { song: Song }) {
  const { personal } = useShared();
  const favourite = personal.favourites?.includes(song.track.id) ?? false;
  return (
    <button
      className="icon favourite"
      aria-pressed={favourite}
      aria-label={`Favourite ${song.track.title}`}
      disabled={!personal.favourites}
      onClick={() => personal.toggleFavourite(song)}
    >
      {favourite ? <HeartFullIcon /> : <HeartIcon />}
    </button>
  );
}

function MoreButton({ song }: { song: Song }) {
  const { openMenu } = useShared();
  return (
    <button
      className="icon"
      aria-haspopup="dialog"
      aria-label={`More for ${song.track.title}`}
      onClick={() => openMenu(song)}
    >
      <MoreIcon />
    </button>
  );
}

interface PlayButtonsProps {
  songs: Song[];
  /** Address of the page these songs are on. */
  source: string;
  label: string;
  player: Player;
}

export function PlayButtons({ songs, source, label, player }: PlayButtonsProps) {
  const playable = songs.filter((song) => song.track.playable);
  const first = playable[0];
  if (!first) return null;
  const isCurrent = player.source === source;
  const isPlaying = isCurrent && player.playing;

  function shuffle() {
    const mixed = shuffled(playable);
    player.play(mixed, mixed[0]!, source);
  }

  return (
    <>
      <button className="primary" onClick={() => (isCurrent ? player.toggle() : player.play(songs, first, source))}>
        {isPlaying ? <PauseIcon /> : <PlayIcon />}
        {isPlaying ? "Pause" : isCurrent ? "Resume" : label}
      </button>
      {playable.length > 1 && (
        <button className="secondary" onClick={shuffle}>
          <ShuffleIcon />
          Shuffle
        </button>
      )}
    </>
  );
}

interface OrderButtonsProps {
  title: string;
  first: boolean;
  last: boolean;
  onMove(by: 1 | -1): void;
  onRemove(): void;
}

export function OrderButtons({ title, first, last, onMove, onRemove }: OrderButtonsProps) {
  return (
    <>
      <button type="button" className="icon" disabled={first} aria-label={`Move ${title} up`} onClick={() => onMove(-1)}>
        <UpIcon />
      </button>
      <button type="button" className="icon" disabled={last} aria-label={`Move ${title} down`} onClick={() => onMove(1)}>
        <DownIcon />
      </button>
      <button type="button" className="icon" aria-label={`Remove ${title}`} onClick={onRemove}>
        <RemoveIcon />
      </button>
    </>
  );
}

/** A list of songs from different albums. Playing one queues the rest. */
export function SongList({ songs, source, player }: { songs: Song[]; source: string; player: Player }) {
  return (
    <ul className="songs">
      {songs.map((song) => (
        <li key={song.track.id}>
          <SongRow song={song}>
            <SongButton
              song={song}
              current={player.track?.id === song.track.id}
              onPlay={() => player.play(songs, song, source)}
            />
          </SongRow>
        </li>
      ))}
    </ul>
  );
}
