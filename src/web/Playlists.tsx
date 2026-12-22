import { useState, type FormEvent } from "react";
import type { Playlist } from "../shared/personal";
import { NewPlaylistForm } from "./SongMenu";
import { OrderButtons, PlayButtons, SongList, SongNames } from "./Songs";
import { useShared } from "./usePersonal";
import type { Player } from "./usePlayer";
import { moveItem, type Song } from "./useQueue";
import { playlistLink } from "./useRoute";

export type SongsById = Map<string, Song>;

interface Props {
  songs: SongsById;
  player: Player;
}

const count = (n: number) => (n === 1 ? "1 song" : `${n} songs`);
const pick = (songs: SongsById, ids: string[]) => ids.flatMap((id) => songs.get(id) ?? []);

/** Stands in for a page until the person's own music has loaded. */
export function NotLoaded() {
  const { personal } = useShared();
  if (!personal.error) return <p className="notice">Loading…</p>;
  return (
    <div className="notice" role="alert">
      <p>{personal.error}</p>
      <button className="text" onClick={personal.reload}>Try again</button>
    </div>
  );
}

export function PlaylistsPage({ songs }: { songs: SongsById }) {
  const { personal } = useShared();
  const [busy, setBusy] = useState(false);
  if (!personal.playlists || !personal.favourites) return <NotLoaded />;

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get("name")).trim();
    if (!name) return;
    setBusy(true);
    if (await personal.createPlaylist(name, [])) form.reset();
    setBusy(false);
  }

  return (
    <>
      <ul className="artists">
        <li>
          <a href="#favourites">
            <strong>Liked Songs</strong>
            <span>{count(pick(songs, personal.favourites).length)}</span>
          </a>
        </li>
        {personal.playlists.map((playlist) => (
          <li key={playlist.id}>
            <a href={playlistLink(playlist.id)}>
              <strong>{playlist.name}</strong>
              <span>{count(pick(songs, playlist.trackIds).length)}</span>
            </a>
          </li>
        ))}
      </ul>
      <NewPlaylistForm busy={busy} onSubmit={create} />
    </>
  );
}

export function FavouritesPage({ songs, player }: Props) {
  const { personal } = useShared();
  if (!personal.favourites) return <NotLoaded />;
  const favourites = pick(songs, personal.favourites);
  return (
    <>
      <a className="back" href="#playlists">Playlists</a>
      <h1>Liked Songs</h1>
      {favourites.length === 0 && <p className="notice">Tap the heart beside a song to keep it here.</p>}
      <div className="album-actions">
        <PlayButtons songs={favourites} source="#favourites" label="Play liked songs" player={player} />
      </div>
      <SongList songs={favourites} source="#favourites" player={player} />
    </>
  );
}

export function PlaylistPage({ id, songs, player }: Props & { id: string }) {
  const { personal } = useShared();
  const [editing, setEditing] = useState(false);
  if (!personal.playlists) return <NotLoaded />;
  const playlist = personal.playlists.find((p) => p.id === id);
  if (!playlist) {
    return (
      <>
        <a className="back" href="#playlists">Playlists</a>
        <p className="notice">This playlist has been deleted.</p>
      </>
    );
  }
  if (editing) return <EditPlaylist playlist={playlist} songs={songs} onDone={() => setEditing(false)} />;

  const list = pick(songs, playlist.trackIds);
  const missing = playlist.trackIds.length - list.length;
  const source = playlistLink(id);
  return (
    <>
      <a className="back" href="#playlists">Playlists</a>
      <h1>{playlist.name}</h1>
      {playlist.trackIds.length === 0 && (
        <p className="notice">To add songs, open the three-dot menu beside any song and choose this playlist.</p>
      )}
      <div className="album-actions">
        <PlayButtons songs={list} source={source} label="Play playlist" player={player} />
        <button className="text" onClick={() => setEditing(true)}>Edit playlist</button>
      </div>
      <SongList songs={list} source={source} player={player} />
      {missing > 0 && <p className="notice">{count(missing)} in this playlist can't be found in TorBox any more.</p>}
    </>
  );
}

function EditPlaylist({ playlist, songs, onDone }: { playlist: Playlist; songs: SongsById; onDone(): void }) {
  const { personal } = useShared();
  const [name, setName] = useState(playlist.name);
  const [trackIds, setTrackIds] = useState(playlist.trackIds);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const saved = await personal.savePlaylist({ id: playlist.id, name, trackIds });
    setBusy(false);
    if (saved) onDone();
  }

  async function remove() {
    setBusy(true);
    if (await personal.deletePlaylist(playlist)) location.hash = "#playlists";
    else setBusy(false);
  }

  return (
    <form className="edit" onSubmit={save}>
      <h1>Edit playlist</h1>
      <label>
        Name
        <input value={name} onChange={(event) => setName(event.target.value)} required maxLength={500} />
      </label>
      <ul className="songs">
        {trackIds.map((id, index) => {
          const song = songs.get(id);
          const title = song?.track.title ?? "Missing song";
          return (
            <li key={id} className="row">
              <div className="song">
                <SongNames title={title} detail={song ? (song.album.artist ?? song.album.title) : "Not in TorBox any more"} />
              </div>
              <OrderButtons
                title={title}
                first={index === 0}
                last={index === trackIds.length - 1}
                onMove={(by) => setTrackIds((ids) => moveItem(ids, index, by))}
                onRemove={() => setTrackIds((ids) => ids.filter((other) => other !== id))}
              />
            </li>
          );
        })}
      </ul>
      <div className="album-actions">
        <button className="primary" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
        <button type="button" className="secondary" disabled={busy} onClick={onDone}>Cancel</button>
        {deleting ? (
          <button type="button" className="secondary danger" disabled={busy} onClick={remove}>Yes, delete this playlist</button>
        ) : (
          <button type="button" className="text" disabled={busy} onClick={() => setDeleting(true)}>Delete playlist</button>
        )}
      </div>
    </form>
  );
}
