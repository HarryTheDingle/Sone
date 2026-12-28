import { useState } from "react";
import type { Album } from "../shared/types";
import { EditAlbum } from "./EditAlbum";
import { CheckIcon, DownloadIcon, PlayIcon } from "./icons";
import {
  isAlbumSavedOffline,
  removeAlbumOffline,
  saveAlbumOffline,
  supportsOfflineStorage,
} from "./offline";
import { Sleeve } from "./Sleeve";
import { PlayButtons, SongRow } from "./Songs";
import { activeChapterIndex, formatTime, useChapters } from "./useChapters";
import { request } from "./useLibrary";
import { useShared } from "./usePersonal";
import type { Player } from "./usePlayer";
import { albumLink, artistLink } from "./useRoute";

interface Props {
  album: Album;
  player: Player;
  onEdited(): Promise<void>;
}

export function AlbumPage({ album, player, onEdited }: Props) {
  const { personal } = useShared();
  const [editing, setEditing] = useState(false);
  const [switchingKind, setSwitchingKind] = useState(false);
  const [versionIndex, setVersionIndex] = useState(0);
  const versions = album.versions && album.versions.length > 1 ? album.versions : null;
  const activeVersion = versions ? versions[versionIndex] ?? versions[0]! : null;
  const activeTracks = activeVersion ? activeVersion.tracks : album.tracks;
  const activeDownload = activeVersion ? activeVersion.download : album.download;
  const activeAlbum = activeVersion ? { ...album, tracks: activeTracks, download: activeDownload } : album;

  const songs = activeTracks.map((track) => ({ album: activeAlbum, track }));
  const source = albumLink(album.id);
  const discs = new Set(activeTracks.map((track) => track.disc)).size;
  const isAudiobook = album.kind === "audiobook";
  const progress = isAudiobook ? personal.getBookProgress(album.id) : null;
  const resumeSong = progress ? songs.find((s) => s.track.id === progress.trackId) : null;

  // Extract embedded MP4/M4B chapters when this is a single-file audiobook (or M4B track).
  const singleTrack = activeTracks.length === 1 ? activeTracks[0]! : null;
  const { chapters, loading: chaptersLoading } = useChapters(singleTrack);
  const playingSingleTrack = singleTrack && player.track?.id === singleTrack.id;
  const currentChapterIdx = playingSingleTrack && chapters.length > 0 ? activeChapterIndex(chapters, player.time) : -1;

  async function toggleKind() {
    if (switchingKind) return;
    setSwitchingKind(true);
    try {
      await request("/api/albums/details", "PUT", {
        id: album.id,
        title: album.title,
        artist: album.artist,
        year: album.year,
        mediaKind: isAudiobook ? "music" : "audiobook",
        trackTitles: Object.fromEntries(album.tracks.map((track) => [track.id, track.title])),
      });
      await onEdited();
    } finally {
      setSwitchingKind(false);
    }
  }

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
          <span className="eyebrow">{isAudiobook ? "Audiobook" : "Album"}</span>
          <h1>{album.title}</h1>
          <p className="album-artist">
            {album.artist ? <a href={artistLink(album.artist)}>{album.artist}</a> : isAudiobook ? "Audiobook" : "Unknown artist"}
            {album.year ? <span> · {album.year}</span> : null}
            <span>
              {" "}·{" "}
              {chapters.length > 0
                ? `${chapters.length} chapters`
                : `${activeTracks.length} ${isAudiobook ? (activeTracks.length === 1 ? "part" : "parts") : activeTracks.length === 1 ? "song" : "songs"}`}
            </span>
          </p>
        </div>
      </div>

      <div className="album-actions">
        {resumeSong && progress ? (
          <button
            type="button"
            className="primary"
            onClick={() => player.play(songs, resumeSong, source, progress.time)}
          >
            <PlayIcon />
            Resume ({formatTime(progress.time)})
          </button>
        ) : (
          <PlayButtons songs={songs} source={source} label="Play" player={player} />
        )}
        <OfflineButton album={activeAlbum} />
        <DownloadButton album={activeAlbum} download={activeDownload} />
        <button type="button" className="secondary" disabled={switchingKind} onClick={() => void toggleKind()}>
          {switchingKind ? "Updating…" : isAudiobook ? "Move to Music" : "Mark as Audiobook"}
        </button>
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

      {singleTrack && (chapters.length > 0 || chaptersLoading) ? (
        <section className="chapters-section">
          <h2>{chaptersLoading ? "Reading chapters…" : `Chapters (${chapters.length})`}</h2>
          {chapters.length > 0 && (
            <ol className="tracks">
              {chapters.map((chapter, index) => (
                <li key={`${chapter.startTime}-${index}`}>
                  <button
                    type="button"
                    className="track"
                    aria-current={index === currentChapterIdx || undefined}
                    onClick={() => {
                      if (playingSingleTrack) {
                        player.seek(chapter.startTime);
                        player.resume();
                      } else {
                        player.play(songs, songs[0]!, source, chapter.startTime);
                      }
                    }}
                  >
                    <span className="track-number">{index + 1}</span>
                    <span className="track-title">{chapter.title}</span>
                    <span className="track-duration">{formatTime(chapter.startTime)}</span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>
      ) : (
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
      )}
    </article>
  );
}

function OfflineButton({ album }: { album: Album }) {
  const [saved, setSaved] = useState(() => isAlbumSavedOffline(album.id));
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!supportsOfflineStorage()) return null;

  async function toggle() {
    setError(null);
    if (saved) {
      await removeAlbumOffline(album.id);
      setSaved(false);
      return;
    }
    setProgress("Starting…");
    try {
      await saveAlbumOffline(album, (done, total) => setProgress(`Saving ${done}/${total}…`));
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't save offline.");
    } finally {
      setProgress(null);
    }
  }

  return (
    <>
      <button type="button" className="secondary" onClick={() => void toggle()} disabled={progress !== null}>
        {saved ? <CheckIcon /> : <DownloadIcon />}
        {progress ?? (saved ? "Saved Offline" : "Save Offline")}
      </button>
      {error && <p className="download-status" role="status">{error}</p>}
    </>
  );
}

function triggerBrowserDownload(url: string, filename: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function DownloadButton({ album, download }: { album: Album; download: Album["download"] }) {
  const [state, setState] = useState<"idle" | "started">("idle");
  const singleTrack = album.tracks.length === 1 ? album.tracks[0]! : null;
  const isEasynews = album.id.startsWith("easynews-");
  const canDownload = Boolean(singleTrack?.url || (download && !isEasynews));
  if (!canDownload) return null;

  const label = singleTrack
    ? `Download ${singleTrack.format}`
    : download && download.albums > 1
      ? `Download Zip (${download.albums})`
      : "Download Zip";

  function start() {
    if (singleTrack) {
      const ext = singleTrack.format.toLowerCase();
      const filename = `${album.title}.${ext}`;
      const sep = singleTrack.url.includes("?") ? "&" : "?";
      triggerBrowserDownload(`${singleTrack.url}${sep}download=1&name=${encodeURIComponent(filename)}`, filename);
    } else if (download) {
      const filename = `${album.title}.zip`;
      const sep = download.url.includes("?") ? "&" : "?";
      triggerBrowserDownload(`${download.url}${sep}direct=1&name=${encodeURIComponent(filename)}`, filename);
    }
    setState("started");
  }

  return (
    <>
      <button type="button" className="secondary" onClick={start}>
        <DownloadIcon />
        {label}
      </button>
      {state === "started" && (
        <p className="download-status" role="status">
          Saving straight to your Downloads folder…
        </p>
      )}
    </>
  );
}
