import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  AddDownloadResult,
  Album,
  CatalogAlbum,
  CatalogAlbumDetail,
  CatalogArtistDetail,
  CatalogTrack,
  DiscoverSearchResult,
  EasynewsRelease,
  ReleaseSearchResult,
  TorrentRelease,
} from "../shared/types";
import { AudiobookSearchResults } from "./AudiobooksPage";
import { CheckIcon, MoreIcon, PlayIcon, PlusIcon } from "./icons";
import { Sleeve } from "./Sleeve";
import { messageFrom, request } from "./useLibrary";
import { useShared } from "./usePersonal";
import type { Player } from "./usePlayer";
import type { Song } from "./useQueue";
import { albumLink, discoverAlbumLink, discoverArtistLink } from "./useRoute";

interface DiscoverProps {
  albums: Album[];
  player: Player;
  say(message: string): void;
  onAdded(): Promise<void>;
}

const QUALITY_RANK: Record<string, number> = {
  FLAC: 100,
  ALAC: 95,
  WAV: 90,
  OPUS: 75,
  M4A: 70,
  AAC: 70,
  OGG: 65,
  MP3: 60,
};

function rankTorrent(t: TorrentRelease): number {
  const fmt = QUALITY_RANK[(t.format ?? "").toUpperCase()] ?? 30;
  return (t.cached ? 1_000_000 : 0) + fmt * 1000 + Math.min(t.seeders, 999);
}

function rankEasynews(e: EasynewsRelease): number {
  return (QUALITY_RANK[e.format.toUpperCase()] ?? 30) * 1000 + Math.min(e.sizeBytes / 1_000_000, 999);
}

export function UnifiedSearchPage({
  query,
  albums,
  player,
  say,
  onAdded,
  libraryMatches,
}: DiscoverProps & {
  query: string;
  libraryMatches: { artists: string[]; albums: Album[]; songs: Song[] };
}) {
  const [scope, setScope] = useState<"all" | "music" | "audiobooks" | "library">("all");
  const [catalog, setCatalog] = useState<DiscoverSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [debouncedQuery, setDebouncedQuery] = useState(query);
  const owned = useMemo(() => ownedLookup(albums), [albums]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query.trim()), 350);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (!debouncedQuery) {
      setCatalog(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    request<DiscoverSearchResult>(`/api/discover/search?q=${encodeURIComponent(debouncedQuery)}&type=all`)
      .then((res) => {
        if (!cancelled) setCatalog(res);
      })
      .catch((cause) => {
        if (!cancelled) setError(messageFrom(cause, "Couldn't search catalog."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedQuery]);

  const filteredLibraryAlbums = useMemo(() => {
    if (scope === "music") return libraryMatches.albums.filter((a) => a.kind !== "audiobook");
    if (scope === "audiobooks") return libraryMatches.albums.filter((a) => a.kind === "audiobook");
    return libraryMatches.albums;
  }, [libraryMatches.albums, scope]);

  const filteredLibrarySongs = useMemo(() => {
    if (scope === "music") return libraryMatches.songs.filter((s) => s.album.kind !== "audiobook");
    if (scope === "audiobooks") return libraryMatches.songs.filter((s) => s.album.kind === "audiobook");
    return libraryMatches.songs;
  }, [libraryMatches.songs, scope]);

  const hasLibrary = filteredLibraryAlbums.length > 0 || filteredLibrarySongs.length > 0;
  const showMusic = scope === "all" || scope === "music";
  const showAudiobooks = scope === "all" || scope === "audiobooks";

  return (
    <div className="discover">
      <div className="tabs" role="tablist" aria-label="Search scope">
        <button type="button" className="pill-chip" aria-pressed={scope === "all"} onClick={() => setScope("all")}>
          All
        </button>
        <button type="button" className="pill-chip" aria-pressed={scope === "music"} onClick={() => setScope("music")}>
          Music
        </button>
        <button
          type="button"
          className="pill-chip"
          aria-pressed={scope === "audiobooks"}
          onClick={() => setScope("audiobooks")}
        >
          Audiobooks
        </button>
        <button type="button" className="pill-chip" aria-pressed={scope === "library"} onClick={() => setScope("library")}>
          In Your Library
        </button>
      </div>

      {hasLibrary && (
        <div className="results">
          {filteredLibraryAlbums.length > 0 && (
            <section className="home-section">
              <div className="section-head">
                <h2>In Your Library · {scope === "audiobooks" ? "Audiobooks" : "Albums"}</h2>
              </div>
              <ul className="shelf">
                {filteredLibraryAlbums.map((album) => (
                  <li key={album.id} className="card">
                    <a href={albumLink(album.id)} aria-current={player.album?.id === album.id || undefined}>
                      <div className="card-art">
                        <Sleeve album={album} />
                        <span className="card-badge">In Library</span>
                      </div>
                      <strong>{album.title}</strong>
                      <span>{album.artist ?? "Unknown artist"}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {filteredLibrarySongs.length > 0 && (
            <section className="home-section">
              <div className="section-head">
                <h2>In Your Library · {scope === "audiobooks" ? "Chapters" : "Songs"}</h2>
              </div>
              <ul className="compact-tracks">
                {filteredLibrarySongs.slice(0, 8).map((song) => (
                  <li key={song.track.id} className="compact-track">
                    <button
                      type="button"
                      className="compact-track-btn"
                      aria-current={player.track?.id === song.track.id || undefined}
                      onClick={() => player.play(filteredLibrarySongs, song, `#search/${encodeURIComponent(query)}`)}
                    >
                      <Sleeve album={song.album} />
                      <span className="compact-track-text">
                        <strong>{song.track.title}</strong>
                        <span>{song.album.artist ?? song.album.title}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {scope === "library" && !hasLibrary && (
        <p className="notice">Nothing in your library matches “{query}”. Switch to “All” to discover and add it.</p>
      )}

      {showMusic && (
        <>
          {loading && <p className="notice">Searching catalog for “{debouncedQuery}”…</p>}
          {error && <p className="notice" role="alert">{error}</p>}
          {catalog && (
            <div className="results">
              {catalog.tracks && catalog.tracks.length > 0 && (
                <section className="home-section">
                  <div className="section-head">
                    <h2>Songs</h2>
                  </div>
                  <ul className="compact-tracks">
                    {catalog.tracks.slice(0, 6).map((t) => (
                      <li key={t.id} className="compact-track">
                        <a
                          className="compact-track-btn"
                          href={t.albumId ? discoverAlbumLink(t.albumId) : "#discover"}
                        >
                          <Sleeve album={{ title: t.album, artist: t.artist, artUrls: t.artUrl ? [t.artUrl] : [] }} />
                          <span className="compact-track-text">
                            <strong>{t.title}</strong>
                            <span>{t.artist} · {t.album}</span>
                          </span>
                        </a>
                        <span className="track-duration">{formatMs(t.durationMs)}</span>
                        {t.albumId && (
                          <a className="pill-chip" href={discoverAlbumLink(t.albumId)}>
                            Open album
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {catalog.albums.length > 0 && (
                <section className="home-section">
                  <div className="section-head">
                    <h2>Catalog Albums</h2>
                  </div>
                  <CatalogAlbumGrid albums={catalog.albums} owned={owned} />
                </section>
              )}
              {catalog.artists.length > 0 && (
                <section className="home-section">
                  <div className="section-head">
                    <h2>Catalog Artists</h2>
                  </div>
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
            </div>
          )}

          {debouncedQuery && (
            <CollatedReleasePanel query={debouncedQuery} player={player} say={say} onAdded={onAdded} />
          )}
        </>
      )}

      {showAudiobooks && debouncedQuery && (
        <AudiobookSearchResults
          query={debouncedQuery}
          say={say}
          onAdded={onAdded}
          showEmpty={scope === "audiobooks"}
        />
      )}
    </div>
  );
}

export function DiscoverPage() {
  const [term, setTerm] = useState("");
  return (
    <div className="discover">
      <div className="discover-hero">
        <h1>Search</h1>
        <form
          className="sp-search-bar"
          onSubmit={(e) => {
            e.preventDefault();
            const q = term.trim();
            if (q) location.hash = `#search/${encodeURIComponent(q)}`;
          }}
        >
          <input
            type="search"
            placeholder="What do you want to listen to?"
            aria-label="Search music and audiobooks"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
        </form>
      </div>

      <section className="home-section">
        <div className="section-head">
          <h2>Browse all</h2>
        </div>
        <div className="browse-grid">
          <a className="browse-tile" style={{ background: "#dc148c" }} href="#albums">
            <span>Music</span>
          </a>
          <a className="browse-tile" style={{ background: "#1e3264" }} href="#audiobooks">
            <span>Audiobooks</span>
          </a>
          <a className="browse-tile" style={{ background: "#5038a0" }} href="#favourites">
            <span>Liked Songs</span>
          </a>
          <a className="browse-tile" style={{ background: "#006450" }} href="#playlists">
            <span>Playlists</span>
          </a>
          <a className="browse-tile" style={{ background: "#ba5d07" }} href="#free">
            <span>Free Music</span>
          </a>
          <a className="browse-tile" style={{ background: "#477d95" }} href="#wishlist">
            <span>Wishlist</span>
          </a>
        </div>
      </section>
    </div>
  );
}

export function DiscoverArtistPage({ id, albums }: DiscoverProps & { id: string }) {
  const [detail, setDetail] = useState<CatalogArtistDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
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

  return (
    <div className="discover">
      <a className="back" href="#discover">Discover</a>
      {loading && <p className="notice">Loading discography…</p>}
      {error && <p className="notice" role="alert">{error}</p>}
      {detail && (
        <>
          <div className="artist-hero">
            <span className="eyebrow">Artist</span>
            <h1>{detail.artist.name}</h1>
            {(detail.artist.disambiguation || detail.artist.country || detail.artist.tags.length > 0) && (
              <p className="discover-meta">
                {[detail.artist.disambiguation, detail.artist.country, ...detail.artist.tags].filter(Boolean).join(" · ")}
              </p>
            )}
          </div>
          {detail.albums.length > 0 ? (
            <section className="home-section">
              <div className="section-head">
                <h2>Discography</h2>
              </div>
              <CatalogAlbumGrid albums={detail.albums} owned={owned} />
            </section>
          ) : (
            <p className="notice">No releases found for this artist on MusicBrainz.</p>
          )}
        </>
      )}
    </div>
  );
}

function matchTrackTokens(title: string): string[] {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function findEasynewsForTrack(title: string, list: EasynewsRelease[]): EasynewsRelease | null {
  const tokens = matchTrackTokens(title);
  if (tokens.length === 0) return null;
  const matches = list.filter((e) => {
    const hay = `${e.title} ${e.filename}`.toLowerCase();
    return tokens.every((t) => hay.includes(t));
  });
  if (matches.length === 0) return null;
  return [...matches].sort((a, b) => rankEasynews(b) - rankEasynews(a))[0] ?? null;
}

function findLibrarySongForTrack(title: string, album: Album | undefined): Song | null {
  if (!album) return null;
  const tokens = matchTrackTokens(title);
  if (tokens.length === 0) return null;
  const found = album.tracks.find((t) => {
    if (!t.playable) return false;
    const lower = t.title.toLowerCase();
    return tokens.every((tok) => lower.includes(tok));
  });
  return found ? { album, track: found } : null;
}

export function DiscoverAlbumPage({ id, albums, player, say, onAdded }: DiscoverProps & { id: string }) {
  const { openMenu } = useShared();
  const [detail, setDetail] = useState<CatalogAlbumDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [trackState, setTrackState] = useState<
    Record<string, { status: "searching" | "album-only"; message?: string }>
  >({});
  const [addingAlbum, setAddingAlbum] = useState(false);
  const [albumAdded, setAlbumAdded] = useState(false);
  const [releases, setReleases] = useState<ReleaseSearchResult | null>(null);
  const [customQuery, setCustomQuery] = useState("");
  const [editingSearch, setEditingSearch] = useState(false);
  const [showUnavailable, setShowUnavailable] = useState(false);
  const owned = useMemo(() => ownedLookup(albums), [albums]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setReleases(null);
    setCustomQuery("");
    setEditingSearch(false);
    setShowUnavailable(false);
    request<CatalogAlbumDetail>(`/api/discover/albums/${encodeURIComponent(id)}`)
      .then((data) => {
        if (!cancelled) setDetail(data);
      })
      .catch((cause) => {
        if (!cancelled) setError(messageFrom(cause, "Couldn't load album tracklist."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const defaultQuery = detail
    ? [detail.album.artist === "Various Artists" ? null : detail.album.artist, detail.album.title]
        .filter(Boolean)
        .join(" ")
    : "";
  const query = customQuery || defaultQuery;

  useEffect(() => {
    if (!query || !detail) return;
    let cancelled = false;
    setReleases(null);
    const params = new URLSearchParams({ q: query });
    if (!customQuery) {
      if (detail.album.artist) params.set("artist", detail.album.artist);
      if (detail.album.title) params.set("album", detail.album.title);
    }
    request<ReleaseSearchResult>(`/api/search?${params.toString()}`)
      .then((data) => {
        if (!cancelled) setReleases(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [query, detail, customQuery]);

  const bestTorrent = useMemo(() => {
    if (!releases || releases.torrents.length === 0) return null;
    return [...releases.torrents].sort((a, b) => rankTorrent(b) - rankTorrent(a))[0] ?? null;
  }, [releases]);

  const existing = detail ? owned.get(albumKey(detail.album.artist, detail.album.title)) : undefined;
  // Partial Easynews single-track saves should NOT block adding the full TorBox album.
  const fullAlbumInLibrary =
    existing &&
    (!existing.id.startsWith("easynews-") || (detail && detail.tracks.length > 0 && existing.tracks.length >= detail.tracks.length))
      ? existing
      : undefined;

  // Pre-match tracks against library + Easynews album search results so we know what's immediately streamable.
  const trackMatches = useMemo(() => {
    if (!detail) return new Map<string, { libSong: Song | null; easynews: EasynewsRelease | null }>();
    const map = new Map<string, { libSong: Song | null; easynews: EasynewsRelease | null }>();
    const enList = releases?.easynews ?? [];
    for (const track of detail.tracks) {
      map.set(track.id, {
        libSong: findLibrarySongForTrack(track.title, existing),
        easynews: findEasynewsForTrack(track.title, enList),
      });
    }
    return map;
  }, [detail, existing, releases]);

  const streamableCount = useMemo(() => {
    let count = 0;
    for (const m of trackMatches.values()) {
      if (m.libSong || m.easynews) count += 1;
    }
    return count;
  }, [trackMatches]);

  const hasAlbumSource = Boolean(fullAlbumInLibrary || bestTorrent);
  const canPlayNow = Boolean(fullAlbumInLibrary || streamableCount > 0 || bestTorrent);

  const visibleTracks = useMemo(() => {
    if (!detail) return [];
    // If no full album source exists and search finished, hide unavailable tracks unless user opts to show all.
    if (!hasAlbumSource && releases !== null && !showUnavailable) {
      return detail.tracks.filter((t) => {
        const m = trackMatches.get(t.id);
        return Boolean(m?.libSong || m?.easynews);
      });
    }
    return detail.tracks;
  }, [detail, hasAlbumSource, releases, showUnavailable, trackMatches]);

  const hiddenUnavailableCount = detail ? detail.tracks.length - visibleTracks.length : 0;

  async function addFullAlbum(target?: TorrentRelease | null) {
    const pick = target ?? bestTorrent;
    if (!pick?.magnet) {
      say("No TorBox release found for this album yet.");
      return;
    }
    setAddingAlbum(true);
    try {
      const res = await request<AddDownloadResult>("/api/torbox/add", "POST", {
        type: "torrent",
        magnet: pick.magnet,
        name: pick.title,
      });
      setAlbumAdded(true);
      say(res.detail || "Added full album to your library.");
      void onAdded();
    } catch (cause) {
      say(messageFrom(cause, "Couldn't add album to TorBox."));
    } finally {
      setAddingAlbum(false);
    }
  }

  /** Resolves a track to a playable Song (saving via Easynews if needed for playlists/Liked Songs). */
  async function resolveTrackSong(track: CatalogTrack, saveToEasynews: boolean): Promise<Song | null> {
    if (!detail) return null;
    const matched = trackMatches.get(track.id);
    if (matched?.libSong) return matched.libSong;

    let bestEn = matched?.easynews ?? null;
    if (!bestEn?.targetToken) {
      setTrackState((s) => ({ ...s, [track.id]: { status: "searching" } }));
      try {
        const q = [detail.album.artist, track.title].filter(Boolean).join(" ");
        const res = await request<ReleaseSearchResult>(`/api/search?q=${encodeURIComponent(q)}`);
        bestEn = [...res.easynews].sort((a, b) => rankEasynews(b) - rankEasynews(a))[0] ?? null;
      } catch (cause) {
        setTrackState((s) => {
          const next = { ...s };
          delete next[track.id];
          return next;
        });
        say(messageFrom(cause, "Couldn't look up that song."));
        return null;
      }
    }

    if (!bestEn?.targetToken) {
      setTrackState((s) => ({
        ...s,
        [track.id]: {
          status: "album-only",
          message: bestTorrent
            ? "Single-song stream isn't on Easynews — add the full album via TorBox to play."
            : "No stream available on Easynews or TorBox for this song.",
        },
      }));
      return null;
    }

    setTrackState((s) => {
      const next = { ...s };
      delete next[track.id];
      return next;
    });

    if (saveToEasynews) {
      await request("/api/easynews/library", "POST", {
        id: bestEn.id,
        title: track.title,
        artist: detail.album.artist,
        album: detail.album.title,
        year: detail.album.year,
        artUrl: detail.album.artUrl,
        filename: bestEn.filename,
        format: bestEn.format,
        sizeBytes: bestEn.sizeBytes,
        duration: bestEn.duration,
        targetToken: bestEn.targetToken,
      });
      void onAdded();
      return easynewsToSong(bestEn, {
        title: track.title,
        artist: detail.album.artist,
        album: detail.album.title,
        artUrl: detail.album.artUrl,
        url: `/api/easynews/tracks/${encodeURIComponent(bestEn.id)}`,
      });
    }

    return easynewsToSong(bestEn, {
      title: track.title,
      artist: detail.album.artist,
      album: detail.album.title,
      artUrl: detail.album.artUrl,
      url: `/api/easynews/stream?target=${encodeURIComponent(bestEn.targetToken)}`,
    });
  }

  async function playTrack(track: CatalogTrack) {
    if (!detail) return;
    const song = await resolveTrackSong(track, false);
    if (song) {
      player.play([song], song, discoverAlbumLink(detail.album.id));
    }
  }

  async function openTrackMenu(track: CatalogTrack) {
    const song = await resolveTrackSong(track, true);
    if (song) openMenu(song);
  }

  async function playAlbumPrimary() {
    if (!detail) return;
    if (fullAlbumInLibrary) {
      const queue = fullAlbumInLibrary.tracks.map((track) => ({ album: fullAlbumInLibrary, track }));
      const first = queue.find((s) => s.track.playable);
      if (first) player.play(queue, first, albumLink(fullAlbumInLibrary.id));
      return;
    }
    // Build a queue from any immediately streamable tracks (library or Easynews)
    const queue: Song[] = [];
    for (const track of detail.tracks) {
      const m = trackMatches.get(track.id);
      if (m?.libSong) {
        queue.push(m.libSong);
      } else if (m?.easynews?.targetToken) {
        queue.push(
          easynewsToSong(m.easynews, {
            title: track.title,
            artist: detail.album.artist,
            album: detail.album.title,
            artUrl: detail.album.artUrl,
            url: `/api/easynews/stream?target=${encodeURIComponent(m.easynews.targetToken)}`,
          }),
        );
      }
    }
    if (queue.length > 0) {
      player.play(queue, queue[0]!, discoverAlbumLink(detail.album.id));
      return;
    }
    if (bestTorrent) {
      await addFullAlbum(bestTorrent);
    }
  }

  return (
    <div className="discover">
      <a className="back" href={detail?.album.artistId ? discoverArtistLink(detail.album.artistId) : "#discover"}>
        {detail?.album.artist ? detail.album.artist : "Discover"}
      </a>

      {loading && <p className="notice">Loading album…</p>}
      {error && <p className="notice" role="alert">{error}</p>}

      {detail && (
        <>
          <div className="album-hero">
            <div className="album-hero-art">
              <Sleeve album={{ title: detail.album.title, artist: detail.album.artist, artUrls: [detail.album.artUrl] }} />
            </div>
            <div className="album-hero-info">
              <span className="eyebrow">{detail.album.type ?? "Album"}</span>
              <h1>{detail.album.title}</h1>
              <p className="album-artist">
                {detail.album.artistId ? (
                  <a href={discoverArtistLink(detail.album.artistId)}>{detail.album.artist}</a>
                ) : (
                  detail.album.artist ?? "Unknown artist"
                )}
                {detail.album.year ? <span> · {detail.album.year}</span> : null}
                {detail.tracks.length > 0 ? <span> · {detail.tracks.length} songs</span> : null}
              </p>
            </div>
          </div>

          <div className="album-actions">
            <button
              type="button"
              className="primary"
              disabled={!canPlayNow || addingAlbum}
              onClick={() => void playAlbumPrimary()}
            >
              <PlayIcon />
              {fullAlbumInLibrary || streamableCount > 0
                ? "Play"
                : addingAlbum
                  ? "Adding…"
                  : bestTorrent
                    ? bestTorrent.cached
                      ? "Add & Play"
                      : "Add via TorBox"
                    : releases
                      ? "Unavailable"
                      : "Checking…"}
            </button>

            {fullAlbumInLibrary ? (
              <a className="secondary" href={albumLink(fullAlbumInLibrary.id)}>
                <CheckIcon />
                In Your Library
              </a>
            ) : (
              <button
                type="button"
                className="secondary"
                disabled={addingAlbum || albumAdded || !bestTorrent}
                onClick={() => void addFullAlbum()}
              >
                {albumAdded ? (
                  <>
                    <CheckIcon />
                    Added to Library
                  </>
                ) : addingAlbum ? (
                  "Adding album…"
                ) : bestTorrent ? (
                  <>
                    <PlusIcon />
                    Add Album to Library{bestTorrent.cached ? " (Instant)" : ""}
                  </>
                ) : releases ? (
                  "No TorBox Album"
                ) : (
                  "Checking TorBox…"
                )}
              </button>
            )}

            {!fullAlbumInLibrary && releases && (
              <button type="button" className="secondary" onClick={() => setEditingSearch((v) => !v)}>
                {editingSearch ? "Cancel" : "Refine search"}
              </button>
            )}
          </div>

          {editingSearch && (
            <form
              className="discover-form"
              onSubmit={(e) => {
                e.preventDefault();
                const value = String(new FormData(e.currentTarget).get("q") ?? "").trim();
                if (value) {
                  setCustomQuery(value);
                  setEditingSearch(false);
                }
              }}
            >
              <input
                type="search"
                name="q"
                defaultValue={query}
                placeholder="e.g. Oklahoma soundtrack or Rodgers Hammerstein"
                aria-label="Custom release search"
                autoFocus
              />
              <button type="submit" className="primary">Search</button>
            </form>
          )}

          {!hasAlbumSource && releases !== null && visibleTracks.length === 0 && (
            <div className="notice" role="status">
              <p>No streams found on TorBox or Easynews for this album.</p>
              {detail.tracks.length > 0 && (
                <button type="button" className="text" onClick={() => setShowUnavailable(true)}>
                  Show all {detail.tracks.length} catalog tracks anyway
                </button>
              )}
            </div>
          )}

          {visibleTracks.length > 0 && (
            <>
              {hiddenUnavailableCount > 0 && (
                <div className="section-head">
                  <span className="discover-meta">
                    Showing {visibleTracks.length} available {visibleTracks.length === 1 ? "song" : "songs"} ({hiddenUnavailableCount} unavailable hidden)
                  </span>
                  <button type="button" className="text" onClick={() => setShowUnavailable(true)}>
                    Show all
                  </button>
                </div>
              )}
              <ol className="tracks discover-tracks">
                {visibleTracks.map((track) => {
                  const state = trackState[track.id];
                  const m = trackMatches.get(track.id);
                  const isBusy = state?.status === "searching";
                  return (
                    <li key={track.id} className="discover-track-li">
                      <div className="discover-track-row">
                        <span className="track-number">{track.number}</span>
                        <span className="track-title">{track.title}</span>
                        <span className="track-duration">{formatMs(track.durationMs)}</span>
                        <div className="discover-track-actions">
                          <button
                            type="button"
                            className="icon-sm"
                            title={m?.libSong ? "Play from library" : "Stream song"}
                            aria-label={`Play ${track.title}`}
                            disabled={isBusy}
                            onClick={() => void playTrack(track)}
                          >
                            <PlayIcon />
                          </button>
                          <button
                            type="button"
                            className="icon-sm"
                            title="Save to Liked Songs or add to playlist"
                            aria-label={`More options for ${track.title}`}
                            disabled={isBusy}
                            onClick={() => void openTrackMenu(track)}
                          >
                            <MoreIcon />
                          </button>
                        </div>
                      </div>
                      {state?.status === "album-only" && (
                        <div className="album-only-notice" role="status">
                          <span>{state.message}</span>
                          {bestTorrent && !albumAdded && !fullAlbumInLibrary && (
                            <button
                              type="button"
                              className="sp-btn-sm"
                              disabled={addingAlbum}
                              onClick={() => void addFullAlbum()}
                            >
                              {addingAlbum ? "Adding…" : "Add full album"}
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </>
          )}

          {query && (
            <CollatedReleasePanel
              query={query}
              initialData={releases}
              albumMeta={detail.album}
              player={player}
              say={say}
              onAdded={onAdded}
            />
          )}
        </>
      )}
    </div>
  );
}

function CatalogAlbumGrid({ albums, owned }: { albums: CatalogAlbum[]; owned: Map<string, Album> }) {
  return (
    <ul className="shelf">
      {albums.map((album) => {
        const existing = owned.get(albumKey(album.artist, album.title));
        const subtitle = [album.artist, album.year ? String(album.year) : null].filter(Boolean).join(" · ");
        return (
          <li key={album.id} className="card">
            <a href={existing ? albumLink(existing.id) : discoverAlbumLink(album.id)}>
              <div className="card-art">
                <Sleeve album={{ title: album.title, artist: album.artist, artUrls: [album.artUrl] }} />
                {existing && <span className="card-badge">In Library</span>}
              </div>
              <strong>{album.title}</strong>
              <span>{subtitle}</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

function CollatedReleasePanel({
  query,
  initialData,
  albumMeta,
  player,
  say,
  onAdded,
}: {
  query: string;
  initialData?: ReleaseSearchResult | null;
  albumMeta?: CatalogAlbum;
  player: Player;
  say(message: string): void;
  onAdded(): Promise<void>;
}) {
  const [result, setResult] = useState<ReleaseSearchResult | null>(initialData ?? null);
  const [loading, setLoading] = useState(!initialData);
  const [showOthers, setShowOthers] = useState(false);
  const [adding, setAdding] = useState<Record<string, boolean>>({});
  const [added, setAdded] = useState<Record<string, boolean>>({});

  const runSearch = useCallback(async (q: string) => {
    setLoading(true);
    try {
      const data = await request<ReleaseSearchResult>(`/api/search?q=${encodeURIComponent(q)}`);
      setResult(data);
    } catch {
      // Quietly handled by empty state.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialData !== undefined) {
      setResult(initialData);
      setLoading(!initialData);
      return;
    }
    void runSearch(query);
  }, [query, initialData, runSearch]);

  const rankedTorrents = useMemo(
    () => (result ? [...result.torrents].sort((a, b) => rankTorrent(b) - rankTorrent(a)) : []),
    [result],
  );
  const bestTorrent = rankedTorrents[0] ?? null;
  const otherTorrents = rankedTorrents.slice(1);

  // Collate Easynews results by normalized title so we don't show duplicate FLAC/MP3 versions of the same track.
  const collatedEasynews = useMemo(() => {
    if (!result) return [];
    const groups = new Map<string, EasynewsRelease[]>();
    for (const item of result.easynews) {
      const k = item.title
        .toLowerCase()
        .replace(/\b(flac|mp3|320|kbps|24bit|16bit|web|cd)\b/g, "")
        .replace(/[^\p{L}\p{N}]/gu, "");
      const list = groups.get(k) ?? [];
      list.push(item);
      groups.set(k, list);
    }
    return [...groups.values()].map((list) => list.sort((a, b) => rankEasynews(b) - rankEasynews(a))[0]!);
  }, [result]);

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
      say(res.detail || "Added album to TorBox.");
      void onAdded();
    } catch (cause) {
      say(messageFrom(cause, "Couldn't add to TorBox."));
    } finally {
      setAdding((s) => ({ ...s, [release.id]: false }));
    }
  }

  async function saveEasynews(item: EasynewsRelease) {
    if (!item.targetToken || adding[item.id] || added[item.id]) return;
    setAdding((s) => ({ ...s, [item.id]: true }));
    try {
      await request("/api/easynews/library", "POST", {
        id: item.id,
        title: item.title,
        artist: albumMeta?.artist ?? null,
        album: albumMeta?.title ?? query,
        year: albumMeta?.year ?? null,
        artUrl: albumMeta?.artUrl ?? null,
        filename: item.filename,
        format: item.format,
        sizeBytes: item.sizeBytes,
        duration: item.duration,
        targetToken: item.targetToken,
      });
      setAdded((s) => ({ ...s, [item.id]: true }));
      say(`Saved “${item.title}” to your library.`);
      void onAdded();
    } catch (cause) {
      say(messageFrom(cause, "Couldn't save track to library."));
    } finally {
      setAdding((s) => ({ ...s, [item.id]: false }));
    }
  }

  function playEasynews(item: EasynewsRelease) {
    const queue = collatedEasynews.map((e) =>
      easynewsToSong(e, {
        title: e.title,
        artist: albumMeta?.artist ?? "Easynews",
        album: albumMeta?.title ?? query,
        artUrl: albumMeta?.artUrl ?? null,
        url: e.streamUrl,
      }),
    );
    const first = queue.find((s) => s.track.id === `easynews-${item.id}`) ?? queue[0];
    if (first) player.play(queue, first, "#discover");
  }

  if (loading) return <p className="notice">Checking TorBox &amp; Easynews…</p>;
  if (!result || (rankedTorrents.length === 0 && collatedEasynews.length === 0)) return null;

  return (
    <section className="releases">
      {bestTorrent && (
        <div className="release-group">
          <div className="section-head">
            <h2>Best Album Match (TorBox)</h2>
            {otherTorrents.length > 0 && (
              <button type="button" className="see-all" onClick={() => setShowOthers((v) => !v)}>
                {showOthers ? "Hide other versions" : `${otherTorrents.length} other versions`}
              </button>
            )}
          </div>
          <ul className="release-list">
            <TorrentRow
              release={bestTorrent}
              adding={Boolean(adding[bestTorrent.id])}
              added={Boolean(added[bestTorrent.id])}
              onAdd={() => void addTorrent(bestTorrent)}
            />
            {showOthers &&
              otherTorrents.map((release) => (
                <TorrentRow
                  key={release.id}
                  release={release}
                  adding={Boolean(adding[release.id])}
                  added={Boolean(added[release.id])}
                  onAdd={() => void addTorrent(release)}
                />
              ))}
          </ul>
        </div>
      )}

      {collatedEasynews.length > 0 && (
        <div className="release-group">
          <div className="section-head">
            <h2>Individual Songs (Easynews)</h2>
          </div>
          <ul className="release-list">
            {collatedEasynews.slice(0, 12).map((item) => {
              const isPlaying = player.track?.id === `easynews-${item.id}`;
              const isAdded = Boolean(added[item.id]);
              return (
                <li key={item.id} className="release-item">
                  <div className="release-main">
                    <div className="release-info">
                      <strong className={isPlaying ? "release-playing" : undefined}>{item.title}</strong>
                      <div className="release-meta">
                        <span>{formatBytes(item.sizeBytes)}</span>
                        {item.duration && <span>{item.duration}</span>}
                      </div>
                    </div>
                    <div className="release-actions">
                      <button type="button" className="icon-sm" onClick={() => playEasynews(item)} aria-label={`Play ${item.title}`}>
                        <PlayIcon />
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        disabled={!item.targetToken || Boolean(adding[item.id]) || isAdded}
                        onClick={() => void saveEasynews(item)}
                      >
                        {isAdded ? "Saved" : adding[item.id] ? "Saving…" : "+ Library"}
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}

function TorrentRow({
  release,
  adding,
  added,
  onAdd,
}: {
  release: TorrentRelease;
  adding: boolean;
  added: boolean;
  onAdd(): void;
}) {
  return (
    <li className="release-item">
      <div className="release-main">
        <div className="release-info">
          <strong>{release.title}</strong>
          <div className="release-meta">
            {release.matchedTrack && <span className="badge badge-cached">Contains song</span>}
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
            disabled={!release.magnet || adding || added}
            onClick={onAdd}
          >
            {added ? "Added" : adding ? "Adding…" : "Add Album"}
          </button>
        </div>
      </div>
    </li>
  );
}

function easynewsToSong(
  item: EasynewsRelease,
  meta: { title: string; artist: string | null; album: string; artUrl: string | null; url: string },
): Song {
  const track = {
    id: `easynews-${item.id}`,
    title: meta.title,
    disc: 1,
    number: null,
    format: item.format,
    playable: true,
    url: meta.url,
  };
  const album: Album = {
    id: `easynews-${item.id}`,
    title: meta.album,
    artist: meta.artist,
    year: null,
    artUrls: meta.artUrl ? [meta.artUrl] : [],
    tracks: [track],
    download: { url: meta.url, albums: 1 },
    needsLookup: false,
    edited: false,
  };
  return { album, track };
}

export type OwnedAlbums = Map<string, Album>;

export function ownedLookup(albums: Album[]): OwnedAlbums {
  const map = new Map<string, Album>();
  for (const album of albums) {
    map.set(albumKey(album.artist, album.title), album);
  }
  return map;
}

export function ownedAlbum(owned: OwnedAlbums, album: { artist: string | null; title: string }): Album | undefined {
  return owned.get(albumKey(album.artist, album.title));
}

function albumKey(artist: string | null, title: string): string {
  const clean = (s: string | null) =>
    (s ?? "")
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, "");
  return `${clean(artist)}::${clean(title)}`;
}

function formatMs(ms: number | null): string {
  if (!ms || ms <= 0) return "";
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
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
