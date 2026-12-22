import { useState } from "react";
import type { Playlist } from "../shared/personal";
import type { Album } from "../shared/types";
import { formatTime } from "../web/useChapters";
import { messageFrom, request } from "../web/useLibrary";
import type { Song } from "../web/useQueue";
import { useShared } from "./context";
import { AddToListIcon, ArtistIcon, BookIcon, CheckIcon, DiscIcon, DownloadIcon, EditIcon, ExternalIcon, HeartFullIcon, HeartIcon, PlayNextIcon, PlusIcon, QueueIcon, TrashIcon } from "./icons";
import { native } from "./native";
import { FormSheet } from "./Sheet";
import { useClock } from "./usePhonePlayer";
import { Cover, count, Row, tap } from "./ui";

/** Everything that can be done with one song. */
export function SongSheet({ song }: { song: Song }) {
  const { albums, nav, personal, player, saved, say, showSheet } = useShared();
  const { album, track } = song;
  const isLiked = personal.favourites?.includes(track.id) ?? false;
  const isSaved = track.id in saved.files;

  const act = (change: () => void, message?: string) => () => {
    change();
    if (message) say(message);
    showSheet(null);
  };

  return (
    <>
      <SheetSong album={album} title={track.title} detail={[album.artist, album.title].filter(Boolean).join(", ")} />
      <div className="sheet-scroll">
        <Row
          icon={isLiked ? <HeartFullIcon /> : <HeartIcon />}
          title={isLiked ? "Remove from Liked Songs" : "Add to Liked Songs"}
          onClick={act(() => {
            tap();
            void personal.toggleFavourite(song);
          })}
        />
        <Row icon={<AddToListIcon />} title="Add to a playlist" disabled={!personal.playlists} onClick={() => showSheet(<PlaylistPicker song={song} />)} />
        <Row icon={<PlayNextIcon />} title="Play next" onClick={act(() => player.playNext(song), "Playing next.")} />
        <Row icon={<QueueIcon />} title="Add to the end of the queue" onClick={act(() => player.addToQueue(song), "Added to the queue.")} />
        {isSaved ? (
          <Row icon={<TrashIcon />} title="Remove from this phone" onClick={act(() => saved.remove([track.id]), "Removed from this phone.")} />
        ) : (
          <Row icon={<DownloadIcon />} title="Save to this phone" onClick={act(() => saved.save([track]), "Saving to this phone.")} />
        )}
        <Row icon={<DiscIcon />} title="Go to album" onClick={act(() => nav.go(albumRoute(album, albums)))} />
        {album.artist && !album.free && (
          <Row icon={<ArtistIcon />} title={`Go to ${album.artist}`} onClick={act(() => nav.go({ page: "artist", name: album.artist! }))} />
        )}
      </div>
    </>
  );
}

/** Free music that isn't in the library has a page of its own. */
export const albumRoute = (album: Album, albums: Album[]) =>
  album.free && !albums.some((other) => other.id === album.id)
    ? ({ page: "free-album", site: album.free.site, id: album.id.slice(album.free.site.length + 1) } as const)
    : ({ page: "album", id: album.id } as const);

function SheetSong({ album, title, detail }: { album: Album; title: string; detail: string }) {
  return (
    <div className="sheet-song">
      <Cover album={album} />
      <span className="song-text">
        <strong>{title}</strong>
        <span>{detail}</span>
      </span>
    </div>
  );
}

function PlaylistPicker({ song }: { song: Song }) {
  const { personal, showSheet } = useShared();
  return (
    <>
      <h2 className="sheet-title">Add to a playlist</h2>
      <div className="sheet-scroll">
        <Row icon={<PlusIcon />} title="New playlist" onClick={() => showSheet(<NewPlaylistSheet song={song} />)} />
        {personal.playlists?.map((playlist) => (
          <Row
            key={playlist.id}
            icon={playlist.trackIds.includes(song.track.id) ? <CheckIcon /> : <AddToListIcon />}
            title={playlist.name}
            detail={count(playlist.trackIds.length, "song")}
            onClick={() => {
              void personal.addToPlaylist(playlist, song);
              showSheet(null);
            }}
          />
        ))}
      </div>
    </>
  );
}

export function NewPlaylistSheet({ song, onCreated }: { song?: Song; onCreated?(playlist: Playlist): void }) {
  const { personal, say, showSheet } = useShared();
  const [busy, setBusy] = useState(false);

  async function create(form: FormData) {
    const name = String(form.get("name")).trim();
    if (!name) return;
    setBusy(true);
    const created = await personal.createPlaylist(name, song ? [song.track.id] : []);
    setBusy(false);
    if (!created) return;
    if (song) say(`Added to ${created.name}.`);
    showSheet(null);
    onCreated?.(created);
  }

  return (
    <FormSheet title="New playlist" action="Create" busy={busy} onSubmit={(form) => void create(form)}>
      <label className="field">
        Name
        <input name="name" required maxLength={500} autoFocus autoComplete="off" />
      </label>
    </FormSheet>
  );
}

interface AlbumSheetProps {
  /** The album with the chosen copy's songs. */
  album: Album;
}

export function AlbumSheet({ album }: AlbumSheetProps) {
  const { albums, library, player, say, showSheet, saved, nav } = useShared();
  const isBook = album.kind === "audiobook";
  const songs = album.tracks.filter((track) => track.playable).map((track) => ({ album, track }));
  const zip = album.id.startsWith("easynews-") ? null : album.download;

  async function move() {
    showSheet(null);
    try {
      await request("/api/albums/details", "PUT", {
        id: album.id,
        title: album.title,
        artist: album.artist,
        year: album.year,
        mediaKind: isBook ? "music" : "audiobook",
        trackTitles: Object.fromEntries(inLibrary(albums, album).tracks.map((track) => [track.id, track.title])),
      });
      await library.reload(false);
      say(isBook ? "Moved to Music." : "Moved to Audiobooks.");
    } catch (cause) {
      say(messageFrom(cause, "Couldn't move that."));
    }
  }

  async function getZip(path: string) {
    showSheet(null);
    say("Preparing the zip. It opens in your browser.");
    try {
      const { url } = await request<{ url: string }>(path);
      await native.open({ url });
    } catch {
      say("TorBox couldn't prepare the download. Try again in a minute.");
    }
  }

  function addAll(where: "next" | "last") {
    if (where === "last" || !player.song) for (const song of songs) player.addToQueue(song);
    else for (const song of songs.toReversed()) player.playNext(song);
    say(where === "next" ? "Playing next." : "Added to the queue.");
    showSheet(null);
  }

  return (
    <>
      <SheetSong album={album} title={album.title} detail={album.artist ?? (isBook ? "Audiobook" : "Unknown artist")} />
      <div className="sheet-scroll">
        <Row icon={<PlayNextIcon />} title="Play next" onClick={() => addAll("next")} />
        <Row icon={<QueueIcon />} title="Add to the end of the queue" onClick={() => addAll("last")} />
        {album.artist && (
          <Row
            icon={<ArtistIcon />}
            title={`Go to ${album.artist}`}
            onClick={() => {
              nav.go({ page: "artist", name: album.artist! });
              showSheet(null);
            }}
          />
        )}
        <Row icon={<EditIcon />} title="Edit details" onClick={() => showSheet(<EditAlbumSheet album={album} />)} />
        <Row icon={isBook ? <DiscIcon /> : <BookIcon />} title={isBook ? "Move to Music" : "Move to Audiobooks"} onClick={() => void move()} />
        {zip && (
          <Row
            icon={<ExternalIcon />}
            title="Download as a zip"
            detail={zip.albums > 1 ? `Has all ${zip.albums} albums saved together` : undefined}
            onClick={() => void getZip(zip.url)}
          />
        )}
        {saved.stateOf(album.tracks).kind === "saved" && (
          <Row
            icon={<TrashIcon />}
            title="Remove from this phone"
            onClick={() => {
              saved.remove(album.tracks.map((track) => track.id));
              say("Removed from this phone.");
              showSheet(null);
            }}
          />
        )}
      </div>
    </>
  );
}

/** Names are kept for the album as the library has it, not for the copy that's been chosen. */
const inLibrary = (albums: Album[], album: Album) => albums.find((other) => other.id === album.id) ?? album;

function EditAlbumSheet({ album }: { album: Album }) {
  const { albums, library, showSheet } = useShared();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const original = inLibrary(albums, album);

  async function run(change: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await change();
      await library.reload(false);
      showSheet(null);
    } catch (cause) {
      setError(messageFrom(cause, "Couldn't save your changes."));
      setBusy(false);
    }
  }

  function save(form: FormData) {
    const value = (name: string) => String(form.get(name) ?? "").trim();
    void run(() =>
      request("/api/albums/details", "PUT", {
        id: original.id,
        title: value("title"),
        artist: value("artist") || null,
        year: value("year") ? Number(value("year")) : null,
        mediaKind: original.kind === "audiobook" ? "audiobook" : "music",
        trackTitles: Object.fromEntries(original.tracks.map((track) => [track.id, value(track.id)])),
      }),
    );
  }

  return (
    <FormSheet title="Edit details" action="Save" busy={busy} error={error} onSubmit={save}>
      <label className="field">
        Title
        <input name="title" defaultValue={original.title} required maxLength={500} />
      </label>
      <label className="field">
        {original.kind === "audiobook" ? "Author" : "Artist"}
        <input name="artist" defaultValue={original.artist ?? ""} maxLength={500} />
      </label>
      <label className="field">
        Year
        <input name="year" defaultValue={original.year ?? ""} inputMode="numeric" pattern="[1-9][0-9]{3}" title="Four digits" />
      </label>
      <fieldset className="field">
        <legend>{original.kind === "audiobook" ? "Parts" : "Songs"}</legend>
        {original.tracks.map((track, index) => (
          <input key={track.id} name={track.id} defaultValue={track.title} aria-label={`Name ${index + 1}`} required maxLength={500} />
        ))}
      </fieldset>
      {original.edited && (
        <Row
          icon={<TrashIcon />}
          title="Go back to the original names"
          disabled={busy}
          onClick={() => void run(() => request(`/api/albums/details?id=${encodeURIComponent(original.id)}`, "DELETE"))}
        />
      )}
    </FormSheet>
  );
}

const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];

export function SpeedSheet() {
  const { player, showSheet } = useShared();
  return (
    <>
      <h2 className="sheet-title">Speed</h2>
      <div className="sheet-scroll chips">
        {RATES.map((rate) => (
          <button
            key={rate}
            type="button"
            className="chip"
            aria-pressed={player.rate === rate}
            onClick={() => {
              tap();
              player.setRate(rate);
              showSheet(null);
            }}
          >
            {rate}×
          </button>
        ))}
      </div>
    </>
  );
}

const MINUTES = [5, 15, 30, 45, 60, 90];

/** `chapterEnd` is when the current chapter finishes, if there are chapters. */
export function SleepSheet({ chapterEnd }: { chapterEnd: number | null }) {
  const { player, showSheet } = useShared();
  const isBook = player.song?.album.kind === "audiobook";
  const choose = (sleep: { minutes?: number; atTime?: number; atEnd?: boolean }) => () => {
    tap();
    player.setSleep(sleep);
    showSheet(null);
  };
  return (
    <>
      <h2 className="sheet-title">Sleep timer</h2>
      {player.sleep && <SleepLeft />}
      <div className="sheet-scroll">
        <div className="chips">
          {MINUTES.map((minutes) => (
            <button key={minutes} type="button" className="chip" onClick={choose({ minutes })}>
              {minutes} min
            </button>
          ))}
        </div>
        {chapterEnd !== null && <Row title="When this chapter ends" onClick={choose({ atTime: chapterEnd })} />}
        <Row title={isBook ? "When this part ends" : "When this song ends"} onClick={choose({ atEnd: true })} />
        {player.sleep && <Row title="Turn off the timer" onClick={choose({})} />}
      </div>
    </>
  );
}

function SleepLeft() {
  const { player } = useShared();
  // Follows the player's clock, so the time left counts down.
  const { time } = useClock();
  const { sleep, rate } = player;
  if (!sleep) return null;
  const left = "until" in sleep ? (sleep.until - Date.now()) / 1000 : "atTime" in sleep ? (sleep.atTime - time) / rate : null;
  return <p className="sheet-note">{left === null ? "Stops when this ends." : `Stops in ${formatTime(left)}.`}</p>;
}
