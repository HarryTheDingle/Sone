import { useState } from "react";
import type { Album } from "../shared/types";
import { EditAlbum } from "./EditAlbum";
import { SiteLink } from "./FreePage";
import { DownloadIcon } from "./icons";
import { Sleeve } from "./Sleeve";
import { PlayButtons, SongRow } from "./Songs";
import { messageFrom, request } from "./useLibrary";
import type { Player } from "./usePlayer";
import { albumLink, artistLink } from "./useRoute";

interface Props {
  album: Album;
  player: Player;
  onEdited(): Promise<void>;
}

export function AlbumPage({ album, player, onEdited }: Props) {
  const [editing, setEditing] = useState(false);
  const songs = album.tracks.map((track) => ({ album, track }));
  const source = albumLink(album.id);
  const discs = new Set(album.tracks.map((track) => track.disc)).size;

  if (editing) {
    const done = async (changed: boolean) => {
      if (changed) await onEdited();
      setEditing(false);
    };
    return <EditAlbum album={album} onDone={done} />;
  }

  return (
    <article className="album">
      <div className="album-side">
        <a className="back" href="#">Your albums</a>
        <Sleeve album={album} />
      </div>
      <div className="album-main">
        <h1>{album.title}</h1>
        <p className="album-artist">
          {album.artist ? <a href={artistLink(album.artist)}>{album.artist}</a> : "Unknown artist"}
          {album.year && <span> {album.year}</span>}
        </p>
        <div className="album-actions">
          <PlayButtons songs={songs} source={source} label="Play album" player={player} />
          {album.download && <DownloadButton download={album.download} />}
          <button className="text" onClick={() => setEditing(true)}>Edit details</button>
          {album.free && <RemoveButton album={album} onRemoved={onEdited} />}
          <SiteLink album={album} />
        </div>
        <ol className="tracks">
          {songs.map((song, index) => (
            <li key={song.track.id}>
              {discs > 1 && song.track.disc !== songs[index - 1]?.track.disc && <h2>Disc {song.track.disc}</h2>}
              <SongRow song={song}>
                <button
                  className="track"
                  disabled={!song.track.playable}
                  aria-current={player.track?.id === song.track.id || undefined}
                  onClick={() => player.play(songs, song, source)}
                >
                  <span className="track-number">{song.track.number ?? ""}</span>
                  <span>{song.track.title}</span>
                  <span className="track-format">
                    {song.track.playable ? song.track.format : `${song.track.format} can't play in a browser`}
                  </span>
                </button>
              </SongRow>
            </li>
          ))}
        </ol>
      </div>
    </article>
  );
}

function RemoveButton({ album, onRemoved }: { album: Album; onRemoved(): Promise<void> }) {
  const [state, setState] = useState<"idle" | "asking" | "removing">("idle");
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setState("removing");
    try {
      await request(`/api/free/${album.id.replace("-", "/")}`, "DELETE");
      location.hash = "#";
      await onRemoved();
    } catch (cause) {
      setError(messageFrom(cause, "Couldn't remove that."));
      setState("idle");
    }
  }

  if (state === "idle") {
    return (
      <>
        <button className="text" onClick={() => setState("asking")}>Remove from library</button>
        {error && <p className="download-status" role="alert">{error}</p>}
      </>
    );
  }
  return (
    <button className="secondary danger" disabled={state === "removing"} onClick={remove}>
      Yes, remove it for everyone
    </button>
  );
}

function DownloadButton({ download }: { download: NonNullable<Album["download"]> }) {
  const [state, setState] = useState<"idle" | "preparing" | "started" | "failed">("idle");
  const label = download.albums > 1 ? `Download all ${download.albums} albums saved together` : "Download album";

  async function start() {
    setState("preparing");
    try {
      const { url } = await request<{ url: string }>(download.url);
      location.assign(url);
      setState("started");
    } catch {
      setState("failed");
    }
  }

  return (
    <>
      <button className="secondary" onClick={start} disabled={state === "preparing"}>
        <DownloadIcon />
        {state === "preparing" ? "Preparing download…" : label}
      </button>
      <p className="download-status" role="status">
        {state === "started" && "Your zip is on its way. Large albums can take a moment to start."}
        {state === "failed" && "TorBox couldn't prepare the download. Try again in a minute."}
      </p>
    </>
  );
}
