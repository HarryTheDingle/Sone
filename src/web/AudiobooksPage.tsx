import { useEffect, useMemo, useState } from "react";
import type { AddDownloadResult, Album, CatalogBook, EasynewsRelease, TorrentRelease } from "../shared/types";
import { PlayIcon } from "./icons";
import { getOfflineAlbumIds, removeAlbumOffline } from "./offline";
import { Sleeve } from "./Sleeve";
import { formatTime } from "./useChapters";
import { messageFrom, request } from "./useLibrary";
import { useShared } from "./usePersonal";
import type { Player } from "./usePlayer";
import { albumLink, searchLink } from "./useRoute";

interface AudiobookSearchResponse {
  query: string;
  books: CatalogBook[];
  torrents: TorrentRelease[];
  easynews: EasynewsRelease[];
}

interface AudiobookResultsProps {
  query: string;
  say(message: string): void;
  onAdded(): Promise<void>;
  /** When true, shows a "no results" notice if nothing matched. */
  showEmpty?: boolean;
}

/** Shared audiobook search results used by the unified topbar search (All & Audiobooks tabs). */
export function AudiobookSearchResults({ query, say, onAdded, showEmpty = false }: AudiobookResultsProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AudiobookSearchResponse | null>(null);
  const [adding, setAdding] = useState<Record<string, boolean>>({});
  const [added, setAdded] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResult(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    request<AudiobookSearchResponse>(`/api/audiobooks/search?q=${encodeURIComponent(trimmed)}`)
      .then((data) => {
        if (!cancelled) setResult(data);
      })
      .catch((cause) => {
        if (!cancelled) setError(messageFrom(cause, "Couldn't search audiobooks."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [query]);

  async function addTorrent(release: TorrentRelease) {
    if (!release.magnet || adding[release.id] || added[release.id]) return;
    setAdding((s) => ({ ...s, [release.id]: true }));
    try {
      const res = await request<AddDownloadResult>("/api/torbox/add", "POST", {
        type: "torrent",
        magnet: release.magnet,
        name: release.title,
      });
      setAdded((s) => ({ ...s, [release.id]: true }));
      say(res.detail || "Added audiobook to TorBox.");
      void onAdded();
    } catch (cause) {
      say(messageFrom(cause, "Couldn't add audiobook to TorBox."));
    } finally {
      setAdding((s) => ({ ...s, [release.id]: false }));
    }
  }

  if (loading && !result) {
    return showEmpty ? <p className="notice">Searching audiobooks for “{query}”…</p> : null;
  }
  if (error) {
    return showEmpty ? <p className="notice" role="alert">{error}</p> : null;
  }
  if (!result) return null;

  const hasBooks = result.books.length > 0;
  const hasTorrents = result.torrents.length > 0;
  if (!hasBooks && !hasTorrents) {
    return showEmpty ? <p className="notice">No audiobooks found for “{result.query}”.</p> : null;
  }

  return (
    <div className="results">
      {hasBooks && (
        <section className="home-section">
          <div className="section-head">
            <h2>Audiobooks</h2>
          </div>
          <ul className="shelf">
            {result.books.slice(0, 10).map((book) => {
              const bookQuery = [book.author, book.title].filter(Boolean).join(" ");
              return (
                <li key={book.id} className="card">
                  <a href={searchLink(bookQuery)}>
                    <div className="card-art">
                      <Sleeve album={{ title: book.title, artist: book.author, artUrls: book.artUrl ? [book.artUrl] : [] }} />
                    </div>
                    <strong>{book.title}</strong>
                    <span>{[book.author, book.year].filter(Boolean).join(" · ") || "Audiobook"}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {hasTorrents && (
        <section className="releases">
          <div className="section-head">
            <h2>TorBox Audiobook Releases ({result.torrents.length})</h2>
          </div>
          <ul className="release-list">
            {result.torrents.slice(0, 15).map((release) => {
              const isAdded = Boolean(added[release.id]);
              const isAdding = Boolean(adding[release.id]);
              return (
                <li key={release.id} className="release-item">
                  <div className="release-main">
                    <div className="release-info">
                      <strong>{release.title}</strong>
                      <div className="release-meta">
                        {release.cached && <span className="badge badge-cached">Instant · Cached</span>}
                        {release.format && <span className="badge">{release.format}</span>}
                        <span>{formatBytes(release.sizeBytes)}</span>
                        <span>{release.seeders} seeders</span>
                      </div>
                    </div>
                    <div className="release-actions">
                      <button
                        type="button"
                        className={release.cached ? "primary" : "secondary"}
                        disabled={!release.magnet || isAdding || isAdded}
                        onClick={() => void addTorrent(release)}
                      >
                        {isAdded ? "Added" : isAdding ? "Adding…" : "Add to Library"}
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

interface Props {
  albums: Album[];
  player: Player;
  say(message: string): void;
  onAdded(): Promise<void>;
}

export function AudiobooksPage({ albums, player, say }: Props) {
  const { personal } = useShared();
  const audiobooks = useMemo(() => albums.filter((a) => a.kind === "audiobook"), [albums]);
  const [offlineIds, setOfflineIds] = useState<Set<string>>(() => getOfflineAlbumIds());
  const offlineAlbums = useMemo(() => albums.filter((a) => offlineIds.has(a.id)), [albums, offlineIds]);

  function resumeBook(book: Album, event: React.MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    const queue = book.tracks.map((track) => ({ album: book, track }));
    const progress = personal.getBookProgress(book.id);
    const resumeSong = (progress && queue.find((s) => s.track.id === progress.trackId)) ?? queue.find((s) => s.track.playable);
    if (resumeSong) {
      player.play(queue, resumeSong, albumLink(book.id), progress?.trackId === resumeSong.track.id ? progress.time : 0);
    }
  }

  async function removeOffline(albumId: string) {
    await removeAlbumOffline(albumId);
    setOfflineIds(getOfflineAlbumIds());
    say("Removed local offline copy.");
  }

  return (
    <div className="discover">
      <div className="discover-hero">
        <h1>Audiobooks</h1>
        <p className="notice">
          Use the search bar at the top to find audiobooks and music together. Open any audiobook or album to save it
          locally for offline listening.
        </p>
      </div>

      {audiobooks.length > 0 && (
        <section className="home-section">
          <div className="section-head">
            <h2>Your Audiobooks</h2>
          </div>
          <ul className="shelf">
            {audiobooks.map((book) => {
              const isOffline = offlineIds.has(book.id);
              const prog = personal.getBookProgress(book.id);
              const pct = prog && prog.duration > 0 ? Math.min(100, Math.round((prog.time / prog.duration) * 100)) : 0;
              return (
                <li key={book.id} className="card">
                  <a href={albumLink(book.id)} aria-current={player.album?.id === book.id || undefined}>
                    <div className="card-art">
                      <Sleeve album={book} />
                      {isOffline ? (
                        <span className="card-badge">Offline</span>
                      ) : prog && prog.time > 0 ? (
                        <span className="card-badge">{formatTime(prog.time)}</span>
                      ) : null}
                      <button
                        type="button"
                        className="fab-play"
                        aria-label={`Play ${book.title}`}
                        onClick={(e) => resumeBook(book, e)}
                      >
                        <PlayIcon />
                      </button>
                    </div>
                    <strong>{book.title}</strong>
                    <span>{book.artist ?? "Audiobook"}</span>
                    {pct > 0 && (
                      <div className="progress-track" aria-hidden="true">
                        <div className="progress-fill" style={{ width: `${pct}%` }} />
                      </div>
                    )}
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {offlineAlbums.length > 0 && (
        <section className="home-section">
          <div className="section-head">
            <h2>Saved Offline on This Device</h2>
          </div>
          <ul className="release-list">
            {offlineAlbums.map((album) => (
              <li key={album.id} className="release-item">
                <div className="release-main">
                  <a href={albumLink(album.id)} className="release-info">
                    <strong>{album.title}</strong>
                    <div className="release-meta">
                      <span className="badge badge-cached">Available Offline</span>
                      <span>{album.artist ?? "Unknown"}</span>
                      <span>{album.tracks.length} {album.tracks.length === 1 ? "part" : "parts"}</span>
                    </div>
                  </a>
                  <div className="release-actions">
                    <button type="button" className="text" onClick={() => void removeOffline(album.id)}>
                      Remove copy
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {audiobooks.length === 0 && (
        <p className="notice">
          No audiobooks in your library yet. Search in the bar above and pick the Audiobooks filter to add `.m4b` or
          MP3 audiobooks via TorBox.
        </p>
      )}
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}
