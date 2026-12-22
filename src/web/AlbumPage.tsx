import { useState } from "react";
import type { Album } from "../shared/types";
import { EditAlbum } from "./EditAlbum";
import { DownloadIcon } from "./icons";
import { Sleeve } from "./Sleeve";
import { PlayButtons, SongRow } from "./Songs";
import { request } from "./useLibrary";
import type { Player } from "./usePlayer";
import { albumLink, artistLink } from "./useRoute";

interface Props {
  album: Album;
  player: Player;
  onEdited(): Promise<void>;
}

export function AlbumPage({ album, player, onEdited }: Props) {
  const [editing, setEditing] = useState(false);
  const [versionIndex, setVersionIndex] = useState(0);
  const versions = album.versions && album.versions.length > 1 ? album.versions : null;
  const activeVersion = versions ? versions[versionIndex] ?? versions[0]! : null;
  const activeTracks = activeVersion ? activeVersion.tracks : album.tracks;
  const activeDownload = activeVersion ? activeVersion.download : album.download;
  const activeAlbum = activeVersion ? { ...album, tracks: activeTracks, download: activeDownload } : album;

  const songs = activeTracks.map((track) => ({ album: activeAlbum, track }));
  const source = albumLink(album.id);
  const discs = new Set(activeTracks.map((track) => track.disc)).size;

  if (editing) {
    const done = async (changed: boolean) => {
      if (changed) await onEdited();
      setEditing(false);
    };
    return <EditAlbum album={album} onDone={done} />;
  }

  return (
    <article className="album-page">
      <div className="album-hero">
        <div className="album-hero-art">
          <Sleeve album={album} />
        </div>
        <div className="album-hero-info">
          <span className="eyebrow">Album</span>
          <h1>{album.title}</h1>
          <p className="album-artist">
            {album.artist ? <a href={artistLink(album.artist)}>{album.artist}</a> : "Unknown artist"}
            {album.year ? <span> · {album.year}</span> : null}
            <span> · {activeTracks.length} {activeTracks.length === 1 ? "song" : "songs"}</span>
          </p>
        </div>
      </div>

      <div className="album-actions">
        <PlayButtons songs={songs} source={source} label="Play" player={player} />
        {activeDownload && !album.id.startsWith("easynews-") && <DownloadButton download={activeDownload} />}
        <button className="text" onClick={() => setEditing(true)}>Edit details</button>
        {versions && (
          <div className="version-switcher" aria-label="Audio format version">
            <span className="version-label">Version:</span>
            {versions.map((v, idx) => (
              <button
                key={v.id}
                type="button"
                className="pill-chip"
                aria-pressed={idx === versionIndex}
                onClick={() => setVersionIndex(idx)}
              >
                {v.format}
              </button>
            ))}
          </div>
        )}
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
                <span className="track-number">{song.track.number ?? index + 1}</span>
                <span className="track-title">{song.track.title}</span>
                {!song.track.playable && (
                  <span className="track-format">{song.track.format} unsupported</span>
                )}
              </button>
            </SongRow>
          </li>
        ))}
      </ol>
    </article>
  );
}

function DownloadButton({ download }: { download: NonNullable<Album["download"]> }) {
  const [state, setState] = useState<"idle" | "preparing" | "started" | "failed">("idle");
  const label = download.albums > 1 ? `Download (${download.albums} albums)` : "Download";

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
        {state === "preparing" ? "Preparing…" : label}
      </button>
      <p className="download-status" role="status">
        {state === "started" && "Your zip is on its way. Large albums can take a moment to start."}
        {state === "failed" && "TorBox couldn't prepare the download. Try again in a minute."}
      </p>
    </>
  );
}
