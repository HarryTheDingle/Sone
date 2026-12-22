import { useMemo, useState } from "react";
import type { AddDownloadResult, Album, CatalogBook, EasynewsRelease, TorrentRelease } from "../shared/types";
import { PlayIcon } from "./icons";
import { getBookProgress, getOfflineAlbumIds, removeAlbumOffline } from "./offline";
import { Sleeve } from "./Sleeve";
import { messageFrom, request } from "./useLibrary";
import type { Player } from "./usePlayer";
import { albumLink } from "./useRoute";

interface AudiobookSearchResponse {
  query: string;
  books: CatalogBook[];
  torrents: TorrentRelease[];
  easynews: EasynewsRelease[];
}

interface Props {
  albums: Album[];
  player: Player;
  say(message: string): void;
  onAdded(): Promise<void>;
}

export function AudiobooksPage({ albums, player, say, onAdded }: Props) {
  const audiobooks = useMemo(() => albums.filter((a) => a.kind === "audiobook"), [albums]);
  const [offlineIds, setOfflineIds] = useState<Set<string>>(() => getOfflineAlbumIds());
  const offlineAlbums = useMemo(() => albums.filter((a) => offlineIds.has(a.id)), [albums, offlineIds]);

  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AudiobookSearchResponse | null>(null);
  const [adding, setAdding] = useState<Record<string, boolean>>({});
  const [added, setAdded] = useState<Record<string, boolean>>({});

  async function search(q: string) {
    const trimmed = q.trim();
    if (!trimmed) return;
    setInput(trimmed);
    setLoading(true);
    setError(null);
    try {
      const data = await request<AudiobookSearchResponse>(
        `/api/audiobooks/search?q=${encodeURIComponent(trimmed)}`,
      );
      setResult(data);
    } catch (cause) {
      setError(messageFrom(cause, "Couldn't search audiobooks."));
    } finally {
      setLoading(false);
    }
  }

  function resumeBook(book: Album, event: React.MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    const queue = book.tracks.map((track) => ({ album: book, track }));
    const progress = getBookProgress(book.id);
    const resumeSong = (progress && queue.find((s) => s.track.id === progress.trackId)) ?? queue.find((s) => s.track.playable);
    if (resumeSong) {
      player.play(queue, resumeSong, albumLink(book.id), progress?.trackId === resumeSong.track.id ? progress.time : 0);
    }
  }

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

  async function removeOffline(albumId: string) {
    await removeAlbumOffline(albumId);
    setOfflineIds(getOfflineAlbumIds());
    say("Removed local offline copy.");
  }

  return (
    <div className="discover">
      <div className="discover-hero">
        <h1>Audiobooks</h1>
        <form
          className="discover-form"
          onSubmit={(e) => {
            e.preventDefault();
            void search(input);
          }}
        >
          <input
            type="search"
            placeholder="Search audiobooks by title or author…"
            aria-label="Search audiobooks"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <button className="primary" type="submit" disabled={loading || !input.trim()}>
            {loading ? "Searching…" : "Search"}
          </button>
        </form>
      </div>

      {audiobooks.length > 0 && (
        <section className="home-section">
          <div className="section-head">
            <h2>Your Audiobooks</h2>
          </div>
          <ul className="shelf">
            {audiobooks.map((book) => {
              const isOffline = offlineIds.has(book.id);
              return (
                <li key={book.id} className="card">
                  <a href={albumLink(book.id)} aria-current={player.album?.id === book.id || undefined}>
                    <div className="card-art">
                      <Sleeve album={book} />
                      {isOffline && <span className="card-badge">Offline</span>}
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

      {error && <p className="notice" role="alert">{error}</p>}

      {result && (
        <div className="results">
          {result.books.length > 0 && (
            <section className="home-section">
              <div className="section-head">
                <h2>Books</h2>
              </div>
              <ul className="shelf">
                {result.books.slice(0, 10).map((book) => (
                  <li key={book.id} className="card">
                    <button
                      type="button"
                      className="discover-card-btn"
                      onClick={() => void search([book.author, book.title].filter(Boolean).join(" "))}
                    >
                      <Sleeve album={{ title: book.title, artist: book.author, artUrls: book.artUrl ? [book.artUrl] : [] }} />
                      <strong>{book.title}</strong>
                      <span>{[book.author, book.year].filter(Boolean).join(" · ")}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {result.torrents.length > 0 && (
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

          {result.torrents.length === 0 && result.books.length === 0 && (
            <p className="notice">No audiobooks found for “{result.query}”.</p>
          )}
        </div>
      )}

      {audiobooks.length === 0 && !result && (
        <p className="notice">
          No audiobooks in your library yet. Search above to add `.m4b` or MP3 audiobooks via TorBox—you can save any
          audiobook or album locally for offline listening on mobile and PC.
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
