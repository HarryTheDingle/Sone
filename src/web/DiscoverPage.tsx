import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AddDownloadResult,
  Album,
  CatalogAlbum,
  CatalogArtistDetail,
  DiscoverSearchResult,
  EasynewsRelease,
  ReleaseSearchResult,
  TorrentRelease,
} from "../shared/types";
import { LibraryTabs } from "./Shelf";
import { Sleeve } from "./Sleeve";
import { PlayAlbumButton } from "./FreePage";
import { messageFrom, request } from "./useLibrary";
import type { Player } from "./usePlayer";
import type { Song } from "./useQueue";
import { albumLink, discoverArtistLink } from "./useRoute";
import { WishButton } from "./WishlistPage";

interface DiscoverProps {
  albums: Album[];
  player: Player;
  say(message: string): void;
  onAdded(): Promise<void>;
}

export function DiscoverPage({ albums, player, say, onAdded }: DiscoverProps) {
  const [input, setInput] = useState("");
  const [catalog, setCatalog] = useState<DiscoverSearchResult | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [releaseQuery, setReleaseQuery] = useState("");
  const releaseRef = useRef<HTMLDivElement | null>(null);

  const owned = useMemo(() => ownedLookup(albums), [albums]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const q = input.trim();
    if (!q) return;
    setReleaseQuery(q);
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const result = await request<DiscoverSearchResult>(`/api/discover/search?q=${encodeURIComponent(q)}&type=all`);
      setCatalog(result);
    } catch (cause) {
      setCatalogError(messageFrom(cause, "Couldn't search MusicBrainz."));
    } finally {
      setCatalogLoading(false);
    }
  }

  function findForAlbum(album: CatalogAlbum) {
    const q = [album.artist, album.title].filter(Boolean).join(" ");
    setReleaseQuery(q);
    requestAnimationFrame(() => releaseRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  return (
    <div className="discover">
      <LibraryTabs page="discover" />
      <nav className="discover-links" aria-label="Discover">
        <a href="#free">Free music</a>
        <a href="#wishlist">Your wishlist</a>
      </nav>
      <form className="discover-form" onSubmit={submit}>
        <input
          type="search"
          placeholder="Search artists, albums, or releases…"
          aria-label="Search for music to add"
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <button className="primary" type="submit" disabled={catalogLoading || !input.trim()}>
          {catalogLoading ? "Searching…" : "Search"}
        </button>
      </form>

      {!catalog && !releaseQuery && (
        <p className="notice">
          Search MusicBrainz for artists and discographies, check what’s already cached on TorBox, or stream audio
          directly from Easynews.
        </p>
      )}

      {catalogError && (
        <p className="notice" role="alert">
          {catalogError}
        </p>
      )}

      {catalog && (
        <div className="results">
          {catalog.artists.length > 0 && (
            <section>
              <h2>Artists</h2>
              <ul className="artists">
                {catalog.artists.map((artist) => (
                  <li key={artist.id}>
                    <a href={discoverArtistLink(artist.id)}>
                      <strong>
                        {artist.name}
                        {artist.disambiguation ? <em className="discover-note"> ({artist.disambiguation})</em> : null}
                      </strong>
                      <span>{[artist.country, ...artist.tags.slice(0, 2)].filter(Boolean).join(" · ")}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {catalog.albums.length > 0 && (
            <section>
              <h2>Albums</h2>
              <CatalogAlbumGrid albums={catalog.albums} owned={owned} player={player} onFindReleases={findForAlbum} />
            </section>
          )}
        </div>
      )}

      <div ref={releaseRef}>
        {releaseQuery && <ReleasePanel query={releaseQuery} player={player} say={say} onAdded={onAdded} />}
      </div>
    </div>
  );
}

export function DiscoverArtistPage({
  id,
  albums,
  player,
  say,
  onAdded,
}: DiscoverProps & { id: string }) {
  const [detail, setDetail] = useState<CatalogArtistDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [releaseQuery, setReleaseQuery] = useState("");
  const releaseRef = useRef<HTMLDivElement | null>(null);
  const owned = useMemo(() => ownedLookup(albums), [albums]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    request<CatalogArtistDetail>(`/api/discover/artists/${encodeURIComponent(id)}`)
      .then((data) => {
        if (!cancelled) setDetail(data);
      })
      .catch((cause) => {
        if (!cancelled) setError(messageFrom(cause, "Couldn't load artist discography."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  function findForAlbum(album: CatalogAlbum) {
    const q = [album.artist ?? detail?.artist.name, album.title].filter(Boolean).join(" ");
    setReleaseQuery(q);
    requestAnimationFrame(() => releaseRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  return (
    <div className="discover">
      <a className="back" href="#discover">
        Discover
      </a>
      {loading && <p className="notice">Loading discography…</p>}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {detail && (
        <>
          <h1>{detail.artist.name}</h1>
          {(detail.artist.disambiguation || detail.artist.country || detail.artist.tags.length > 0) && (
            <p className="discover-meta">
              {[detail.artist.disambiguation, detail.artist.country, ...detail.artist.tags].filter(Boolean).join(" · ")}
            </p>
          )}
          <div className="album-actions">
            <button
              className="secondary"
              type="button"
              onClick={() => {
                setReleaseQuery(detail.artist.name);
                requestAnimationFrame(() => releaseRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
              }}
            >
              Search all releases for {detail.artist.name}
            </button>
          </div>
          {detail.albums.length > 0 ? (
            <div className="results">
              {byType(detail.albums).map(([type, list]) => (
                <section key={type}>
                  <h2>{type}</h2>
                  <CatalogAlbumGrid albums={list} owned={owned} player={player} onFindReleases={findForAlbum} />
                </section>
              ))}
            </div>
          ) : (
            <p className="notice">No releases found for this artist on MusicBrainz.</p>
          )}
        </>
      )}
      <div ref={releaseRef}>
        {releaseQuery && <ReleasePanel query={releaseQuery} player={player} say={say} onAdded={onAdded} />}
      </div>
    </div>
  );
}

/** The order to show a discography in. Anything else comes last. */
const TYPES = { Album: "Albums", EP: "EPs", Single: "Singles", Live: "Live", Compilation: "Compilations" } as const;

function byType(albums: CatalogAlbum[]): [string, CatalogAlbum[]][] {
  const isKnown = (type: string | null) => type !== null && type in TYPES;
  const groups = Object.entries(TYPES).map(([type, heading]): [string, CatalogAlbum[]] => [
    heading,
    albums.filter((album) => album.type === type),
  ]);
  groups.push(["Other", albums.filter((album) => !isKnown(album.type))]);
  return groups.filter(([, list]) => list.length > 0);
}

function CatalogAlbumGrid({
  albums,
  owned,
  player,
  onFindReleases,
}: {
  albums: CatalogAlbum[];
  owned: OwnedAlbums;
  player: Player;
  onFindReleases(album: CatalogAlbum): void;
}) {
  return (
    <ul className="shelf">
      {albums.map((album) => {
        const existing = ownedAlbum(owned, album);
        const subtitle = [album.artist, album.year ? String(album.year) : null, album.type].filter(Boolean).join(" · ");
        return (
          <li key={album.id} className="discover-card">
            {existing ? (
              <a href={albumLink(existing.id)}>
                <Sleeve album={{ title: album.title, artist: album.artist, artUrls: [album.artUrl] }} />
                <strong>{album.title}</strong>
                <span>{subtitle}</span>
                <span className="badge badge-owned">In library</span>
              </a>
            ) : (
              <button type="button" className="discover-card-btn" onClick={() => onFindReleases(album)}>
                <Sleeve album={{ title: album.title, artist: album.artist, artUrls: [album.artUrl] }} />
                <strong>{album.title}</strong>
                <span>{subtitle}</span>
              </button>
            )}
            {existing ? <PlayAlbumButton album={existing} player={player} /> : <WishButton album={album} />}
          </li>
        );
      })}
    </ul>
  );
}

function ReleasePanel({
  query,
  player,
  say,
  onAdded,
}: {
  query: string;
  player: Player;
  say(message: string): void;
  onAdded(): Promise<void>;
}) {
  const [cachedOnly, setCachedOnly] = useState(false);
  const [result, setResult] = useState<ReleaseSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<Record<string, boolean>>({});
  const [added, setAdded] = useState<Record<string, boolean>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const runSearch = useCallback(async (q: string, onlyCached: boolean) => {
    setLoading(true);
    setError(null);
    try {
      const data = await request<ReleaseSearchResult>(
        `/api/search?q=${encodeURIComponent(q)}&cachedOnly=${onlyCached ? "true" : "false"}`,
      );
      setResult(data);
    } catch (cause) {
      setError(messageFrom(cause, "Couldn't search releases."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void runSearch(query, cachedOnly);
  }, [query, cachedOnly, runSearch]);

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
      say(res.detail || "Added to TorBox.");
      void onAdded();
    } catch (cause) {
      say(messageFrom(cause, "Couldn't add release to TorBox."));
    } finally {
      setAdding((s) => ({ ...s, [release.id]: false }));
    }
  }

  function playEasynews(release: EasynewsRelease, all: EasynewsRelease[]) {
    const toSong = (item: EasynewsRelease): Song => {
      const track = {
        id: `easynews-${item.id}`,
        title: item.title,
        disc: 1,
        number: null,
        format: item.format,
        playable: true,
        url: item.streamUrl,
      };
      const album: Album = {
        id: `easynews-${item.id}`,
        title: query,
        artist: "Easynews",
        year: null,
        artUrls: [],
        tracks: [track],
        download: { url: item.streamUrl, albums: 1 },
        needsLookup: false,
        edited: false,
      };
      return { album, track };
    };
    const queue = all.map(toSong);
    const first = queue.find((s) => s.track.id === `easynews-${release.id}`) ?? queue[0];
    if (first) player.play(queue, first, "#discover");
  }

  return (
    <section className="releases">
      <div className="releases-head">
        <h2>Releases for “{query}”</h2>
        <div className="releases-controls">
          <button
            type="button"
            className="secondary"
            aria-pressed={cachedOnly}
            onClick={() => setCachedOnly((v) => !v)}
          >
            Cached on TorBox only
          </button>
          {result && (
            <span className="releases-sources">
              Knaben: {result.sources.knaben} · TorBox cache: {result.sources.torboxCache} · Easynews:{" "}
              {result.sources.easynews}
            </span>
          )}
        </div>
      </div>

      {loading && <p className="notice">Searching TorBox cache and Easynews…</p>}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      {!loading && result && (
        <>
          {result.torrents.length > 0 && (
            <div className="release-group">
              <h3>TorBox / Torrents ({result.torrents.length})</h3>
              <ul className="release-list">
                {result.torrents.map((release) => {
                  const isExpanded = Boolean(expanded[release.id]);
                  const isAdding = Boolean(adding[release.id]);
                  const isAdded = Boolean(added[release.id]);
                  return (
                    <li key={release.id} className="release-item">
                      <div className="release-main">
                        <div className="release-info">
                          <strong>{release.title}</strong>
                          <div className="release-meta">
                            {release.cached && <span className="badge badge-cached">Cached</span>}
                            {release.format && <span className="badge">{release.format}</span>}
                            <span>{formatBytes(release.sizeBytes)}</span>
                            <span>{release.seeders} seeders</span>
                            {release.tracker && <span>{release.tracker}</span>}
                          </div>
                        </div>
                        <div className="release-actions">
                          {release.files.length > 0 && (
                            <button
                              type="button"
                              className="text"
                              onClick={() => setExpanded((s) => ({ ...s, [release.id]: !s[release.id] }))}
                            >
                              {isExpanded ? "Hide files" : `Files (${release.files.length})`}
                            </button>
                          )}
                          <button
                            type="button"
                            className={release.cached ? "primary" : "secondary"}
                            disabled={!release.magnet || isAdding || isAdded}
                            onClick={() => void addTorrent(release)}
                          >
                            {isAdded ? "Added ✓" : isAdding ? "Adding…" : "Add to Library"}
                          </button>
                        </div>
                      </div>
                      {isExpanded && release.files.length > 0 && (
                        <ul className="release-files">
                          {release.files.map((file, idx) => (
                            <li key={`${file.name}-${idx}`}>
                              <span>{file.name}</span>
                              <span>{formatBytes(file.sizeBytes)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {result.easynews.length > 0 && (
            <div className="release-group">
              <h3>Easynews ({result.easynews.length})</h3>
              <ul className="release-list">
                {result.easynews.map((release) => {
                  const isPlaying = player.track?.id === `easynews-${release.id}`;
                  return (
                    <li key={release.id} className="release-item">
                      <div className="release-main">
                        <div className="release-info">
                          <strong className={isPlaying ? "release-playing" : undefined}>{release.title}</strong>
                          <div className="release-meta">
                            <span className="badge">{release.format}</span>
                            <span>{formatBytes(release.sizeBytes)}</span>
                            {release.duration && <span>{release.duration}</span>}
                          </div>
                        </div>
                        <div className="release-actions">
                          <button
                            type="button"
                            className="primary"
                            onClick={() => playEasynews(release, result.easynews)}
                          >
                            {isPlaying ? "Playing" : "Play"}
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {result.torrents.length === 0 && result.easynews.length === 0 && (
            <p className="notice">
              {cachedOnly
                ? "No cached releases found on TorBox for this query. Try turning off “Cached on TorBox only”."
                : "No audio releases found for this query."}
            </p>
          )}
        </>
      )}
    </section>
  );
}

export type OwnedAlbums = Map<string, Album>;

export function ownedAlbum(owned: OwnedAlbums, { artist, title }: CatalogAlbum): Album | undefined {
  return owned.get(albumKey(artist, title));
}

export function ownedLookup(albums: Album[]): OwnedAlbums {
  const map = new Map<string, Album>();
  for (const album of albums) {
    map.set(albumKey(album.artist, album.title), album);
  }
  return map;
}

function albumKey(artist: string | null, title: string): string {
  const clean = (s: string | null) =>
    (s ?? "")
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, "");
  return `${clean(artist)}::${clean(title)}`;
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
