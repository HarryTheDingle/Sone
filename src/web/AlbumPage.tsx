import { useState } from "react";
import type { Album } from "../shared/types";
import { EditAlbum } from "./EditAlbum";
import { DownloadIcon, PauseIcon, PlayIcon } from "./icons";
import { Sleeve } from "./Sleeve";
import { request } from "./useLibrary";
import type { Player } from "./usePlayer";
import { artistLink } from "./useRoute";

interface Props {
  album: Album;
  player: Player;
  onEdited(): Promise<void>;
}

export function AlbumPage({ album, player, onEdited }: Props) {
  const [editing, setEditing] = useState(false);
  const first = album.tracks.find((track) => track.playable);
  const isCurrent = player.album?.id === album.id;
  const isPlaying = isCurrent && player.playing;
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
          {first && (
            <button className="primary" onClick={() => (isCurrent ? player.toggle() : player.play(album, first))}>
              {isPlaying ? <PauseIcon /> : <PlayIcon />}
              {isPlaying ? "Pause" : isCurrent ? "Resume" : "Play album"}
            </button>
          )}
          <DownloadButton download={album.download} />
          <button className="text" onClick={() => setEditing(true)}>Edit details</button>
        </div>
        <ol className="tracks">
          {album.tracks.map((track, index) => (
            <li key={track.id}>
              {discs > 1 && track.disc !== album.tracks[index - 1]?.disc && <h2>Disc {track.disc}</h2>}
              <button
                className="track"
                disabled={!track.playable}
                aria-current={player.track?.id === track.id || undefined}
                onClick={() => player.play(album, track)}
              >
                <span className="track-number">{track.number ?? ""}</span>
                <span>{track.title}</span>
                <span className="track-format">
                  {track.playable ? track.format : `${track.format} can't play in a browser`}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </article>
  );
}

function DownloadButton({ download }: { download: Album["download"] }) {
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
