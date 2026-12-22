import { useCallback, useEffect, useState } from "react";
import type { Album, Library } from "../shared/types";
import { DownloadIcon, PauseIcon, PlayIcon } from "./icons";
import { PlayerBar } from "./PlayerBar";
import { Sleeve } from "./Sleeve";
import { usePlayer, type Player } from "./usePlayer";

export function App() {
  const { albums, error, loading, reload } = useLibrary();
  const player = usePlayer();
  const openId = useHash();
  const open = albums?.find((album) => album.id === openId);

  return (
    <div className="app">
      <header>
        <a className="wordmark" href="#">Debridspot</a>
        <button className="text" onClick={reload} disabled={loading}>
          {loading ? "Checking TorBox…" : "Check for new music"}
        </button>
      </header>
      <main>
        {error && (
          <div className="notice" role="alert">
            <p>{error}</p>
            <button className="text" onClick={reload}>Try again</button>
          </div>
        )}
        {!albums && !error && <p className="notice">Loading your music…</p>}
        {albums && (open ? <AlbumPage key={open.id} album={open} player={player} /> : <Shelf albums={albums} player={player} />)}
      </main>
      <PlayerBar player={player} />
    </div>
  );
}

function Shelf({ albums, player }: { albums: Album[]; player: Player }) {
  if (albums.length === 0) {
    return (
      <div className="notice">
        <h1>No music here yet</h1>
        <p>Save an album to TorBox, then choose “Check for new music”.</p>
      </div>
    );
  }
  return (
    <>
      <h1>Your albums</h1>
      <ul className="shelf">
        {albums.map((album) => (
          <li key={album.id}>
            <a href={`#${encodeURIComponent(album.id)}`} aria-current={player.album?.id === album.id || undefined}>
              <Sleeve album={album} />
              <strong>{album.title}</strong>
              <span>{album.artist ?? "Unknown artist"}</span>
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}

function AlbumPage({ album, player }: { album: Album; player: Player }) {
  const first = album.tracks.find((track) => track.playable);
  const isCurrent = player.album?.id === album.id;
  const isPlaying = isCurrent && player.playing;
  const discs = new Set(album.tracks.map((track) => track.disc)).size;

  return (
    <article className="album">
      <div className="album-side">
        <a className="back" href="#">Your albums</a>
        <Sleeve album={album} />
      </div>
      <div className="album-main">
        <h1>{album.title}</h1>
        <p className="album-artist">
          {album.artist ?? "Unknown artist"}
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
      const response = await fetch(download.url);
      const { url } = (await response.json()) as { url?: string };
      if (!response.ok || !url) throw new Error("No download link");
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

function useLibrary() {
  const [albums, setAlbums] = useState<Album[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (fresh: boolean) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/library${fresh ? "?fresh" : ""}`);
      const body = (await response.json()) as Library & { error?: string };
      if (!response.ok) throw new Error(body.error);
      setAlbums(body.albums);
    } catch (cause) {
      // Network failures and expired sign-ins surface as TypeError or bad JSON.
      const known = cause instanceof Error && cause.constructor === Error && cause.message;
      setError(known || "Couldn't load your music. Check your connection, or reload the page to sign in again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => void load(false), [load]);
  return { albums, error, loading, reload: () => void load(true) };
}

function useHash(): string {
  const read = () => decodeURIComponent(location.hash.slice(1));
  const [hash, setHash] = useState(read);
  useEffect(() => {
    const update = () => {
      setHash(read());
      window.scrollTo(0, 0);
    };
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);
  return hash;
}
