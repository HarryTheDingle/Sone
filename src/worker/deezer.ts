import type {
  CatalogAlbum,
  CatalogAlbumDetail,
  CatalogArtist,
  CatalogArtistDetail,
  CatalogTrack,
  DiscoverSearchResult,
} from "../shared/types";

export interface DeezerEnv {
  /** Overridden in tests if needed. */
  DEEZER_API_URL?: string;
}

interface DzArtist {
  id: number;
  name: string;
  nb_fan?: number;
  picture_medium?: string;
  picture_big?: string;
}

interface DzAlbum {
  id: number;
  title: string;
  cover_medium?: string;
  cover_big?: string;
  release_date?: string;
  record_type?: string;
  artist?: { id: number; name: string };
}

interface DzTrack {
  id: number;
  title: string;
  duration?: number;
  track_position?: number;
  disk_number?: number;
  artist?: { id: number; name: string };
  album?: { id: number; title: string; cover_medium?: string; cover_big?: string };
}

const VARIOUS_ARTISTS_RE =
  /^(?:various artists|verschillende artiesten|artistes divers|varios artistas|verschiedene interpreten|artisti vari|vários artistas|diverse interpreten)$/i;

function normalizeArtistName(name: string): string {
  return VARIOUS_ARTISTS_RE.test(name.trim()) ? "Various Artists" : name;
}

async function fetchDeezer<T>(env: DeezerEnv, path: string, params: Record<string, string> = {}): Promise<T> {
  const base = env.DEEZER_API_URL ?? "https://api.deezer.com";
  const url = new URL(path, base);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  const response = await fetch(url, {
    headers: { Accept: "application/json", "Accept-Language": "en-US,en;q=0.9" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Deezer HTTP ${response.status}`);
  const data = (await response.json()) as T & { error?: { message?: string } };
  if (data && typeof data === "object" && "error" in data && data.error) {
    throw new Error(data.error.message ?? "Deezer API error");
  }
  return data;
}

function parseYear(date?: string): number | null {
  const m = date?.match(/^(\d{4})/);
  return m ? Number(m[1]) : null;
}

function formatRecordType(raw?: string): string | null {
  if (!raw) return null;
  if (raw === "ep") return "EP";
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function toCatalogArtist(a: DzArtist): CatalogArtist {
  return {
    id: `dz-${a.id}`,
    name: normalizeArtistName(a.name),
    disambiguation: null,
    country: null,
    tags: [],
  };
}

function toCatalogAlbum(a: DzAlbum, fallbackArtist?: { id: string; name: string }): CatalogAlbum {
  const rawArtist = a.artist?.name ?? fallbackArtist?.name ?? null;
  return {
    id: `dz-${a.id}`,
    title: a.title,
    artist: rawArtist ? normalizeArtistName(rawArtist) : null,
    artistId: a.artist ? `dz-${a.artist.id}` : fallbackArtist?.id ?? null,
    year: parseYear(a.release_date),
    type: formatRecordType(a.record_type),
    artUrl: a.cover_big ?? a.cover_medium ?? "",
  };
}

export function isDeezerId(id: string): boolean {
  return /^dz-\d+$/.test(id);
}

export async function searchDeezerCatalog(
  env: DeezerEnv,
  query: string,
  type: "all" | "album" | "artist" = "all",
): Promise<DiscoverSearchResult> {
  const trimmed = query.trim();
  if (!trimmed) return { query: trimmed, albums: [], artists: [], tracks: [] };

  const [albumsRes, artistsRes, tracksRes] = await Promise.all([
    type === "artist"
      ? Promise.resolve({ data: [] as DzAlbum[] })
      : fetchDeezer<{ data?: DzAlbum[] }>(env, "/search/album", { q: trimmed, limit: "20" }),
    type === "album"
      ? Promise.resolve({ data: [] as DzArtist[] })
      : fetchDeezer<{ data?: DzArtist[] }>(env, "/search/artist", { q: trimmed, limit: "10" }),
    type !== "all"
      ? Promise.resolve({ data: [] as DzTrack[] })
      : fetchDeezer<{ data?: DzTrack[] }>(env, "/search/track", { q: trimmed, limit: "12" }),
  ]);

  const tracks = (tracksRes.data ?? []).map((t) => ({
    id: `dz-${t.id}`,
    title: t.title,
    artist: t.artist?.name ?? "Unknown artist",
    artistId: t.artist ? `dz-${t.artist.id}` : null,
    album: t.album?.title ?? t.title,
    albumId: t.album ? `dz-${t.album.id}` : null,
    artUrl: t.album?.cover_big ?? t.album?.cover_medium ?? "",
    durationMs: typeof t.duration === "number" ? t.duration * 1000 : null,
  }));

  return {
    query: trimmed,
    albums: (albumsRes.data ?? []).map((a) => toCatalogAlbum(a)),
    artists: (artistsRes.data ?? []).map(toCatalogArtist),
    tracks,
  };
}

/**
 * Resolves a free-text song query (e.g. "Bohemian Rhapsody") to its artist + parent album
 * so torrent searches can find the album/discography on TorBox.
 */
export async function resolveTrackToAlbum(
  env: DeezerEnv,
  query: string,
): Promise<{ artist: string; album: string; track: string } | null> {
  try {
    const res = await fetchDeezer<{ data?: DzTrack[] }>(env, "/search/track", { q: query, limit: "3" });
    const hit = res.data?.find((t) => t.artist?.name && t.album?.title);
    if (!hit?.artist?.name || !hit.album?.title) return null;
    return { artist: hit.artist.name, album: hit.album.title, track: hit.title };
  } catch {
    return null;
  }
}

export async function getDeezerArtistDetail(env: DeezerEnv, prefixedId: string): Promise<CatalogArtistDetail> {
  const id = prefixedId.replace(/^dz-/, "");
  const [artist, albumsRes] = await Promise.all([
    fetchDeezer<DzArtist>(env, `/artist/${id}`),
    fetchDeezer<{ data?: DzAlbum[] }>(env, `/artist/${id}/albums`, { limit: "50" }),
  ]);

  const catalogArtist = toCatalogArtist(artist);
  const seen = new Set<string>();
  const albums = (albumsRes.data ?? [])
    .filter((a) => {
      const k = a.title.trim().toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((a) => toCatalogAlbum(a, { id: catalogArtist.id, name: catalogArtist.name }))
    .sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || a.title.localeCompare(b.title));

  return { artist: catalogArtist, albums };
}

export async function getDeezerAlbumDetail(env: DeezerEnv, prefixedId: string): Promise<CatalogAlbumDetail> {
  const id = prefixedId.replace(/^dz-/, "");
  const data = await fetchDeezer<DzAlbum & { tracks?: { data?: DzTrack[] } }>(env, `/album/${id}`);
  const album = toCatalogAlbum(data);
  const tracks: CatalogTrack[] = (data.tracks?.data ?? []).map((t, idx) => ({
    id: `dz-${t.id}`,
    number: t.track_position ?? idx + 1,
    disc: t.disk_number ?? 1,
    title: t.title,
    durationMs: typeof t.duration === "number" ? t.duration * 1000 : null,
  }));
  return { album, tracks };
}

/** Finds related artists on Deezer and returns a curated set of their albums. */
export async function getRelatedAlbumsForArtist(
  env: DeezerEnv,
  artistName: string,
): Promise<{ seed: string; albums: CatalogAlbum[] }> {
  const seed = artistName.trim();
  if (!seed) return { seed, albums: [] };

  const found = await fetchDeezer<{ data?: DzArtist[] }>(env, "/search/artist", { q: seed, limit: "3" });
  const artist = found.data?.[0];
  if (!artist) return { seed, albums: [] };

  const related = await fetchDeezer<{ data?: DzArtist[] }>(env, `/artist/${artist.id}/related`, { limit: "6" });
  const peers = (related.data ?? []).slice(0, 4);
  if (peers.length === 0) return { seed, albums: [] };

  const albumLists = await Promise.allSettled(
    peers.map(async (peer) => {
      const res = await fetchDeezer<{ data?: DzAlbum[] }>(env, `/artist/${peer.id}/albums`, { limit: "6" });
      return (res.data ?? [])
        .filter((a) => !a.record_type || a.record_type === "album")
        .slice(0, 3)
        .map((a) => toCatalogAlbum(a, { id: `dz-${peer.id}`, name: normalizeArtistName(peer.name) }));
    }),
  );

  const seen = new Set<string>();
  const albums: CatalogAlbum[] = [];
  for (const res of albumLists) {
    if (res.status !== "fulfilled") continue;
    for (const album of res.value) {
      const key = `${(album.artist ?? "").toLowerCase()}::${album.title.toLowerCase()}`;
      if (seen.has(key) || !album.artUrl) continue;
      seen.add(key);
      albums.push(album);
    }
  }
  return { seed, albums: albums.slice(0, 12) };
}

