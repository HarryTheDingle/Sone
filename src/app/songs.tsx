import { memo, useRef, type RefObject } from "react";
import type { Album } from "../shared/types";
import type { Song } from "../web/useQueue";
import { bestVersion } from "./useSaved";
import { useShared } from "./context";
import { HeartFullIcon, HeartIcon, MoreIcon, PauseIcon, PlayIcon, SavedIcon, ShuffleIcon } from "./icons";
import { SongSheet } from "./menus";
import type { Place } from "./native";
import { Cover, count, Round, tap } from "./ui";

/** An album as it should be played, using the copy on this phone when there is one. */
export function playableAlbum(album: Album, version: number): Album {
  const chosen = album.versions?.[version];
  return chosen ? { ...album, tracks: chosen.tracks, download: chosen.download } : album;
}

export const songsOf = (album: Album): Song[] => album.tracks.map((track) => ({ album, track }));

/** Starts an album, or picks an audiobook up where it was left. */
export function usePlayAlbum(): (album: Album) => void {
  const { player, placeOf, saved } = useShared();
  return (album) => {
    const songs = songsOf(playableAlbum(album, bestVersion(album, saved.files)));
    const place = album.kind === "audiobook" ? placeOf(album.id) : null;
    const resumed = place && songs.find((song) => song.track.id === place.trackId);
    const first = resumed ?? songs.find((song) => song.track.playable);
    tap();
    if (first) player.play(songs, first, `album/${album.id}`, resumed ? place.time : 0);
  };
}

interface RowProps {
  song: Song;
  /** Shown instead of the cover on an album's own page. */
  number?: number;
  detail?: string;
  onPlay(): void;
}

/** A song with its cover, a heart and a menu. */
export function SongRow({ song, number, detail, onPlay }: RowProps) {
  const { player, personal, saved, showSheet } = useShared();
  const { track, album } = song;
  const isCurrent = player.song?.track.id === track.id;
  // Kept aside so rows only redraw when what they show has changed.
  const actions = useRef<Actions>(null!);
  actions.current = {
    play: onPlay,
    like() {
      tap();
      void personal.toggleFavourite(song);
    },
    more: () => showSheet(<SongSheet song={song} />),
  };
  return (
    <SongLine
      song={song}
      number={number}
      detail={detail ?? (number === undefined ? [album.artist, album.title].filter(Boolean).join(", ") : "")}
      isCurrent={isCurrent}
      isPlaying={isCurrent && player.playing}
      isLiked={personal.favourites?.includes(track.id) ?? false}
      isSaved={track.id in saved.files}
      actions={actions}
    />
  );
}

interface Actions {
  play(): void;
  like(): void;
  more(): void;
}

interface LineProps {
  song: Song;
  number: number | undefined;
  detail: string;
  isCurrent: boolean;
  isPlaying: boolean;
  isLiked: boolean;
  isSaved: boolean;
  actions: RefObject<Actions>;
}

const same = (a: LineProps, b: LineProps) =>
  a.song.track === b.song.track && a.song.album === b.song.album && a.number === b.number && a.detail === b.detail &&
  a.isCurrent === b.isCurrent && a.isPlaying === b.isPlaying && a.isLiked === b.isLiked && a.isSaved === b.isSaved;

const SongLine = memo(function SongLine({ song, number, detail, isCurrent, isPlaying, isLiked, isSaved, actions }: LineProps) {
  const { track, album } = song;
  return (
    <div className="song">
      <button type="button" className="song-main" disabled={!track.playable} aria-current={isCurrent || undefined} onClick={() => actions.current.play()}>
        {number === undefined ? (
          <Cover album={album} />
        ) : (
          <span className="song-number">{isCurrent ? <Bars moving={isPlaying} /> : number}</span>
        )}
        <span className="song-text">
          <strong>{track.title}</strong>
          {(detail || isSaved || !track.playable) && (
            <span>
              {isSaved && <SavedIcon />}
              {track.playable ? detail : `${track.format} files can't be played here`}
            </span>
          )}
        </span>
      </button>
      {track.playable && (
        <>
          <Round label={`Like ${track.title}`} on={isLiked} className="heart" onClick={() => actions.current.like()}>
            {isLiked ? <HeartFullIcon /> : <HeartIcon />}
          </Round>
          <Round label={`More for ${track.title}`} aria-haspopup="dialog" onClick={() => actions.current.more()}>
            <MoreIcon />
          </Round>
        </>
      )}
    </div>
  );
}, same);

/** Marks the song that's playing. */
export function Bars({ moving }: { moving: boolean }) {
  return (
    <span className={`bars${moving ? " moving" : ""}`} role="img" aria-label="Playing now">
      <i />
      <i />
      <i />
    </span>
  );
}

/** Songs from different albums. Playing one queues the rest. */
export function SongList({ songs, source }: { songs: Song[]; source: string }) {
  const { player } = useShared();
  return (
    <ul className="songs">
      {songs.map((song) => (
        <li key={song.track.id}>
          <SongRow song={song} onPlay={() => player.play(songs, song, source)} />
        </li>
      ))}
    </ul>
  );
}

/** Play and Shuffle for a page of songs. Audiobooks are only played in order. */
export function PlayBar({ songs, source }: { songs: Song[]; source: string }) {
  const { player } = useShared();
  const playable = songs.filter((song) => song.track.playable);
  const first = playable[0];
  if (!first) return null;
  const isCurrent = player.source === source && player.song !== null;
  return (
    <div className="play-bar">
      <button
        type="button"
        className="capsule"
        onClick={() => {
          tap();
          if (isCurrent) player.toggle();
          else player.play(songs, first, source);
        }}
      >
        {isCurrent && player.playing ? <PauseIcon /> : <PlayIcon />}
        {isCurrent && player.playing ? "Pause" : "Play"}
      </button>
      {first.album.kind !== "audiobook" && (
        <button
          type="button"
          className="capsule quiet"
          disabled={playable.length < 2}
          onClick={() => {
            tap();
            player.playShuffled(playable, source);
          }}
        >
          <ShuffleIcon />
          Shuffle
        </button>
      )}
    </div>
  );
}

/** An album in a shelf or grid. */
export function AlbumTile({ album, detail }: { album: Album; detail?: string }) {
  const { nav, placeOf, player } = useShared();
  const place = album.kind === "audiobook" ? placeOf(album.id) : null;
  const done = place ? heard(album, place) : 0;
  return (
    <button type="button" className="tile" aria-current={player.song?.album.id === album.id || undefined} onClick={() => nav.go({ page: "album", id: album.id })}>
      <Cover album={album} />
      {done > 0 && <Done share={done} />}
      <strong>{album.title}</strong>
      <span>{detail ?? album.artist ?? (album.kind === "audiobook" ? "Audiobook" : "Unknown artist")}</span>
    </button>
  );
}

/** How much of an audiobook has been heard, from 0 to 1. Parts are taken to be about as long as each other. */
export function heard(book: Album, place: Place): number {
  const part = Math.max(0, book.tracks.findIndex((track) => track.id === place.trackId));
  return (part + (place.duration > 0 ? place.time / place.duration : 0)) / book.tracks.length;
}

export function Done({ share }: { share: number }) {
  return (
    <span className="done" aria-hidden="true">
      <span style={{ width: `${Math.min(100, Math.max(3, share * 100))}%` }} />
    </span>
  );
}

export const songCount = (album: Album) =>
  album.kind === "audiobook" ? count(album.tracks.length, "part") : count(album.tracks.length, "song");
