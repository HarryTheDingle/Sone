import type { CatalogAlbum, CatalogArtist, CatalogArtistDetail, DiscoverSearchResult } from "../shared/types";

export interface MusicBrainzEnv {
  /** Overridden by the demo server. */
  MUSICBRAINZ_URL?: string;
}

export interface Match {
  title: string;
  artist: string;
  year: number | null;
  artUrl: string;
}

interface ArtistCredit {
  name: string;
  joinphrase?: string;
  artist?: { id?: string; name?: string };
}

interface Tag {
  name?: string;
  count?: number;
}

interface ReleaseGroup {
  id: string;
  title: string;
  "primary-type"?: string | null;
  "secondary-types"?: string[];
  "first-release-date"?: string | null;
  "artist-credit"?: ArtistCredit[];
}

interface Artist {
  id: string;
  name: string;
  disambiguation?: string | null;
  country?: string | null;
  tags?: Tag[];
}

/** MusicBrainz is unreachable or asked us to slow down. Worth trying again later. */
export class LookupUnavailable extends Error {}

export class MusicBrainzError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const USER_AGENT = "Debridspot/1.0 (https://github.com/HarryTheDingle/debridspot)";
const EDITION = /\s*[([][^)\]]*[)\]]\s*$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Finds an album on MusicBrainz. Only accepts the same artist and title, because
 * wrong artwork is worse than none.
 */
export async function findAlbum(env: MusicBrainzEnv, artist: string, title: string): Promise<Match | null> {
  const plainTitle = title.replace(EDITION, "") || title;
  const url = new URL("/ws/2/release-group", env.MUSICBRAINZ_URL ?? "https://musicbrainz.org");
  url.searchParams.set("query", `artist:${quote(artist)} AND releasegroup:${quote(plainTitle)}`);
  url.searchParams.set("fmt", "json");
  url.searchParams.set("limit", "10");

  let groups: ReleaseGroup[];
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    groups = ((await response.json()) as { "release-groups"?: ReleaseGroup[] })["release-groups"] ?? [];
  } catch (error) {
    throw new LookupUnavailable(error instanceof Error ? error.message : "Unknown error");
  }

  const matches = groups.filter((group) => {
    const credits = group["artist-credit"] ?? [];
    const names = [creditName(group), ...credits.map((c) => c.name), ...credits.map((c) => c.artist?.name ?? "")];
    return same(group.title, plainTitle) && names.some((name) => same(name, artist));
  });
  const best = matches.find((group) => group["primary-type"] === "Album") ?? matches[0];
  if (!best) return null;

  const year = Number(best["first-release-date"]?.slice(0, 4));
  return {
    // Keeps "(Deluxe Edition)" and the like, which MusicBrainz leaves out.
    title: best.title + title.slice(plainTitle.length),
    artist: creditName(best),
    year: year || null,
    artUrl: `https://coverartarchive.org/release-group/${best.id}/front-500`,
  };
}

const PAGE_SIZE = 100;
const MAX_ALBUMS = 500;
/** MusicBrainz often turns requests away for a moment when it's busy. */
const TRIES = 3;
const RETRY_DELAY = 1100;

export const coverUrl = (releaseGroup: string) => `https://coverartarchive.org/release-group/${releaseGroup}/front-250`;

async function fetchMB<T>(env: MusicBrainzEnv, path: string, params: Record<string, string>): Promise<T> {
  const url = new URL(`/ws/2/${path}`, env.MUSICBRAINZ_URL ?? "https://musicbrainz.org");
  url.searchParams.set("fmt", "json");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  let response: Response;
  try {
    for (let attempt = 1; ; attempt++) {
      response = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(15_000),
      });
      if (response.status !== 503 || attempt === TRIES) break;
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY));
    }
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

function toCatalogArtist(artist: Artist): CatalogArtist {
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

function toCatalogAlbum(rg: ReleaseGroup, fallbackArtist?: { id: string; name: string }): CatalogAlbum {
  const credit = rg["artist-credit"]?.[0];
  const artistName = creditName(rg) || fallbackArtist?.name || null;
  const artistId = credit?.artist?.id ?? fallbackArtist?.id ?? null;
  return {
    id: rg.id,
    title: rg.title,
    artist: artistName,
    artistId,
    year: parseYear(rg["first-release-date"]),
    type: rg["secondary-types"]?.[0] ?? rg["primary-type"] ?? null,
    artUrl: coverUrl(rg.id),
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
      ? Promise.resolve({ "release-groups": [] as ReleaseGroup[] })
      : fetchMB<{ "release-groups"?: ReleaseGroup[] }>(env, "release-group", { query: trimmed, limit: "20" }),
    type === "album"
      ? Promise.resolve({ artists: [] as Artist[] })
      : fetchMB<{ artists?: Artist[] }>(env, "artist", { query: trimmed, limit: "12" }),
  ]);

  return {
    query: trimmed,
    albums: (albumsRes["release-groups"] ?? []).map((rg) => toCatalogAlbum(rg)),
    artists: (artistsRes.artists ?? []).map(toCatalogArtist),
  };
}

/** Everything the artist has officially released. MusicBrainz sends up to 100 at a time. */
async function discography(env: MusicBrainzEnv, artist: string): Promise<ReleaseGroup[]> {
  const groups: ReleaseGroup[] = [];
  while (groups.length < MAX_ALBUMS) {
    const page = await fetchMB<{ "release-groups"?: ReleaseGroup[] }>(env, "release-group", {
      artist,
      "release-group-status": "website-default",
      limit: String(PAGE_SIZE),
      offset: String(groups.length),
    });
    const found = page["release-groups"] ?? [];
    groups.push(...found);
    if (found.length < PAGE_SIZE) break;
  }
  return groups;
}

export async function getArtistDetail(env: MusicBrainzEnv, artistId: string): Promise<CatalogArtistDetail> {
  if (!UUID_RE.test(artistId)) {
    throw new MusicBrainzError(400, "Invalid MusicBrainz artist ID.");
  }
  const [data, groups] = await Promise.all([
    fetchMB<Artist>(env, `artist/${artistId}`, { inc: "tags" }),
    discography(env, artistId),
  ]);
  const artist = toCatalogArtist(data);
  const albums = groups
    .map((rg) => toCatalogAlbum(rg, { id: artist.id, name: artist.name }))
    .sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999) || a.title.localeCompare(b.title));
  return { artist, albums };
}

interface MBReleaseSummary {
  id: string;
  status?: string;
}

interface MBMedium {
  position?: number;
  tracks?: Array<{
    id?: string;
    number?: string;
    position?: number;
    title?: string;
    length?: number | null;
    recording?: { id?: string; title?: string; length?: number | null };
  }>;
}

export async function getAlbumDetail(env: MusicBrainzEnv, releaseGroupId: string): Promise<import("../shared/types").CatalogAlbumDetail> {
  if (!UUID_RE.test(releaseGroupId)) {
    throw new MusicBrainzError(400, "Invalid MusicBrainz release-group ID.");
  }
  const rg = await fetchMB<ReleaseGroup & { releases?: MBReleaseSummary[] }>(
    env,
    `release-group/${releaseGroupId}`,
    { inc: "artist-credits+releases" },
  );
  const album = toCatalogAlbum(rg);
  const official = rg.releases?.find((r) => r.status === "Official") ?? rg.releases?.[0];
  if (!official) {
    return { album, tracks: [] };
  }

  const release = await fetchMB<{ media?: MBMedium[] }>(env, `release/${official.id}`, { inc: "recordings" });
  const tracks: import("../shared/types").CatalogTrack[] = [];
  for (const medium of release.media ?? []) {
    const disc = medium.position ?? 1;
    for (const t of medium.tracks ?? []) {
      const title = t.title ?? t.recording?.title;
      if (!title) continue;
      tracks.push({
        id: t.id ?? t.recording?.id ?? `${disc}-${t.position ?? tracks.length + 1}`,
        number: t.position ?? (Number(t.number) || tracks.length + 1),
        disc,
        title,
        durationMs: t.length ?? t.recording?.length ?? null,
      });
    }
  }
  return { album, tracks };
}

function creditName(group: ReleaseGroup): string {
  return (group["artist-credit"] ?? []).map((credit) => (credit.name ?? credit.artist?.name ?? "") + (credit.joinphrase ?? "")).join("");
}

function quote(text: string): string {
  return `"${text.replace(/[\\"]/g, "\\$&")}"`;
}

function same(a: string, b: string): boolean {
  const plain = simplify(a);
  return plain !== "" && plain === simplify(b);
}

function simplify(text: string): string {
  return text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/^the\s+/, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
}
