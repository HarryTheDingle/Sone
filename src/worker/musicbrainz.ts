import type { CatalogAlbum, CatalogArtist, CatalogArtistDetail, DiscoverSearchResult } from "../shared/types";

export interface MusicBrainzEnv {
  /** Overridden by the demo server or tests. */
  MUSICBRAINZ_API_URL?: string;
}

const USER_AGENT = "Debridspot/1.0 (https://github.com/HarryTheDingle/debridspot)";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface MBArtistCredit {
  name?: string;
  artist?: { id?: string; name?: string };
}

interface MBTag {
  name?: string;
  count?: number;
}

interface MBReleaseGroup {
  id: string;
  title: string;
  "primary-type"?: string | null;
  "first-release-date"?: string | null;
  "artist-credit"?: MBArtistCredit[];
}

interface MBArtist {
  id: string;
  name: string;
  disambiguation?: string | null;
  country?: string | null;
  tags?: MBTag[];
  "release-groups"?: MBReleaseGroup[];
}

export class MusicBrainzError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function fetchMB<T>(env: MusicBrainzEnv, path: string, params: Record<string, string>): Promise<T> {
  const base = env.MUSICBRAINZ_API_URL ?? "https://musicbrainz.org";
  const url = new URL(`/ws/2/${path}`, base);
  url.searchParams.set("fmt", "json");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  let response: Response;
  try {
    response = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new MusicBrainzError(502, "MusicBrainz isn't responding right now.");
  }

  if (response.status === 404) throw new MusicBrainzError(404, "Artist or release not found.");
  if (!response.ok) throw new MusicBrainzError(502, "MusicBrainz returned an error. Try again in a moment.");
  return (await response.json()) as T;
}

function parseYear(date?: string | null): number | null {
  const match = date?.match(/^(\d{4})/);
  return match ? Number(match[1]) : null;
}

function coverArtUrl(releaseGroupId: string): string {
  return `https://coverartarchive.org/release-group/${releaseGroupId}/front-250`;
}

function toCatalogArtist(artist: MBArtist): CatalogArtist {
  const tags = (artist.tags ?? [])
    .filter((t): t is { name: string; count?: number } => Boolean(t.name))
    .sort((a, b) => (b.count ?? 0) - (a.count ?? 0))
    .slice(0, 6)
    .map((t) => t.name);
  return {
    id: artist.id,
    name: artist.name,
    disambiguation: artist.disambiguation || null,
    country: artist.country || null,
    tags,
  };
}

function toCatalogAlbum(rg: MBReleaseGroup, fallbackArtist?: { id: string; name: string }): CatalogAlbum {
  const credit = rg["artist-credit"]?.[0];
  const artistName =
    rg["artist-credit"]?.map((c) => c.name ?? c.artist?.name ?? "").join("") || fallbackArtist?.name || null;
  const artistId = credit?.artist?.id ?? fallbackArtist?.id ?? null;
  return {
    id: rg.id,
    title: rg.title,
    artist: artistName,
    artistId,
    year: parseYear(rg["first-release-date"]),
    type: rg["primary-type"] ?? null,
    artUrl: coverArtUrl(rg.id),
  };
}

export async function searchCatalog(
  env: MusicBrainzEnv,
  query: string,
  type: "all" | "album" | "artist" = "all",
): Promise<DiscoverSearchResult> {
  const trimmed = query.trim();
  if (!trimmed) return { query: trimmed, albums: [], artists: [] };

  const [albumsRes, artistsRes] = await Promise.all([
    type === "artist"
      ? Promise.resolve({ "release-groups": [] as MBReleaseGroup[] })
      : fetchMB<{ "release-groups"?: MBReleaseGroup[] }>(env, "release-group", { query: trimmed, limit: "20" }),
    type === "album"
      ? Promise.resolve({ artists: [] as MBArtist[] })
      : fetchMB<{ artists?: MBArtist[] }>(env, "artist", { query: trimmed, limit: "12" }),
  ]);

  return {
    query: trimmed,
    albums: (albumsRes["release-groups"] ?? []).map((rg) => toCatalogAlbum(rg)),
    artists: (artistsRes.artists ?? []).map(toCatalogArtist),
  };
}

export async function getArtistDetail(env: MusicBrainzEnv, artistId: string): Promise<CatalogArtistDetail> {
  if (!UUID_RE.test(artistId)) {
    throw new MusicBrainzError(400, "Invalid MusicBrainz artist ID.");
  }
  const data = await fetchMB<MBArtist>(env, `artist/${artistId}`, { inc: "release-groups+tags" });
  const artist = toCatalogArtist(data);
  const albums = (data["release-groups"] ?? [])
    .map((rg) => toCatalogAlbum(rg, { id: artist.id, name: artist.name }))
    .sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999) || a.title.localeCompare(b.title));
  return { artist, albums };
}
