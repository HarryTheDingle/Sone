import type { Album, FreeAlbum, FreeSearchResult, FreeSite, Track } from "../shared/types";
import { BadRequest } from "./input";

export interface FreeEnv {
  /** Free from https://devportal.jamendo.com. Without it, only the Internet Archive is searched. */
  JAMENDO_CLIENT_ID?: string;
  /** Overridden by the demo server. */
  ARCHIVE_URL?: string;
  JAMENDO_URL?: string;
}

export class FreeMusicError extends Error {}

const MAX_RESULTS = 30;
const ARCHIVE_ID = /^[\w.-]{1,150}$/;
const JAMENDO_ID = /^\d{1,12}$/;

/** Music whose artists allow it to be shared: live recordings on the Internet Archive, and Jamendo. */
export async function searchFree(env: FreeEnv, query: string): Promise<FreeSearchResult> {
  // Letters and digits only, so nothing typed can act as search syntax.
  const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.slice(0, 8) ?? [];
  if (words.length === 0) return { albums: [], sites: { archive: "ok", jamendo: env.JAMENDO_CLIENT_ID ? "ok" : "unconfigured" } };

  const [archive, jamendo] = await Promise.allSettled([
    searchArchive(env, words),
    env.JAMENDO_CLIENT_ID ? searchJamendo(env, words.join(" ")) : [],
  ]);
  for (const result of [archive, jamendo]) {
    if (result.status === "rejected") console.warn("Free music search failed", String(result.reason));
  }
  return {
    albums: [...(jamendo.status === "fulfilled" ? jamendo.value : []), ...(archive.status === "fulfilled" ? archive.value : [])],
    sites: {
      archive: archive.status === "fulfilled" ? "ok" : "error",
      jamendo: !env.JAMENDO_CLIENT_ID ? "unconfigured" : jamendo.status === "fulfilled" ? "ok" : "error",
    },
  };
}

/** Loads an album with links to its songs, which play straight from the site. */
export async function freeAlbum(env: FreeEnv, site: FreeSite, id: string): Promise<Album> {
  return site === "archive" ? archiveAlbum(env, id) : jamendoAlbum(env, id);
}

async function getJson<T>(url: URL, site: string): Promise<T> {
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": "Debridspot/1.0", Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as T;
  } catch {
    throw new FreeMusicError(`${site} isn't responding. Try again in a minute.`);
  }
}

// Internet Archive

/** Repeated values come as a list. */
type Text = string | string[] | undefined;

interface ArchiveItem {
  identifier: string;
  title?: Text;
  creator?: Text;
  date?: Text;
  venue?: Text;
  coverage?: Text;
  collection?: Text;
}

interface ArchiveFile {
  name: string;
  format?: string;
  title?: string;
  track?: string;
}

/** The Live Music Archive, which only holds artists who allow their shows to be shared. */
const LIVE_MUSIC = "etree";

const first = (value: Text) => (Array.isArray(value) ? value[0] : value)?.trim() || null;
const archiveArt = (id: string) => `https://archive.org/services/img/${id}`;

async function searchArchive(env: FreeEnv, words: string[]): Promise<FreeAlbum[]> {
  const url = new URL("/advancedsearch.php", env.ARCHIVE_URL ?? "https://archive.org");
  const matches = words.map((word) => `(title:${word} OR creator:${word} OR coverage:${word})`);
  url.searchParams.set("q", [`collection:${LIVE_MUSIC}`, `mediatype:${LIVE_MUSIC}`, ...matches].join(" AND "));
  for (const field of ["identifier", "title", "creator", "date", "venue", "coverage"]) url.searchParams.append("fl[]", field);
  url.searchParams.set("sort[]", "downloads desc");
  url.searchParams.set("rows", String(MAX_RESULTS));
  url.searchParams.set("output", "json");

  const result = await getJson<{ response?: { docs?: ArchiveItem[] } }>(url, "The Internet Archive");
  return (result.response?.docs ?? [])
    .filter((item) => ARCHIVE_ID.test(item.identifier))
    .map((item) => ({ ...describeShow(item), site: "archive", id: item.identifier, artUrl: archiveArt(item.identifier) }));
}

function describeShow(item: Omit<ArchiveItem, "identifier">) {
  const date = first(item.date)?.slice(0, 10) ?? null;
  const venue = first(item.venue);
  return {
    title: venue && date ? `${venue}, ${date}` : (first(item.title) ?? "Live recording"),
    artist: first(item.creator),
    year: Number(date?.slice(0, 4)) || null,
    detail: first(item.coverage),
  };
}

async function archiveAlbum(env: FreeEnv, id: string): Promise<Album> {
  if (!ARCHIVE_ID.test(id)) throw new BadRequest("Unexpected request.");
  const origin = env.ARCHIVE_URL ?? "https://archive.org";
  const item = await getJson<{ metadata?: Omit<ArchiveItem, "identifier">; files?: ArchiveFile[] }>(
    new URL(`/metadata/${id}`, origin),
    "The Internet Archive",
  );
  if (![item.metadata?.collection].flat().includes(LIVE_MUSIC)) {
    throw new BadRequest("That isn't in the Internet Archive's live music collection.");
  }
  const songs = (item.files ?? []).filter((file) => file.format?.endsWith("MP3") && file.name.endsWith(".mp3"));
  songs.sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  const { title, artist, year } = describeShow(item.metadata!);
  return album("archive", id, {
    title,
    artist,
    year,
    artUrl: archiveArt(id),
    page: `https://archive.org/details/${id}`,
    tracks: songs.map((file) => ({
      title: file.title?.trim() || file.name.replace(/^.*\/|\.mp3$/g, ""),
      number: parseInt(file.track ?? "", 10) || null,
      disc: discNumber(file.name),
      url: `${origin}/download/${id}/${file.name.split("/").map(encodeURIComponent).join("/")}`,
    })),
  });
}

/** Reads names such as "gd77-05-08d2t01.mp3" and "Disc 2 - 01.mp3". */
function discNumber(name: string): number {
  const matches = [...name.matchAll(/(?<![a-z])d(?:is[ck])?[ _-]?(\d{1,2})[ _-]*(?:(?<=[ _-])|t(?:rack)?)\d/gi)];
  return Number(matches.at(-1)?.[1]) || 1;
}

// Jamendo

interface JamendoAlbum {
  id: string;
  name: string;
  artist_name?: string;
  releasedate?: string;
  image?: string;
  tracks?: { id: string; name: string; position?: string; audio?: string }[];
}

async function jamendo(env: FreeEnv, path: string, params: Record<string, string>): Promise<JamendoAlbum[]> {
  if (!env.JAMENDO_CLIENT_ID) throw new FreeMusicError("Add a Jamendo client ID in Cloudflare as JAMENDO_CLIENT_ID.");
  const url = new URL(`/v3.0/${path}`, env.JAMENDO_URL ?? "https://api.jamendo.com");
  for (const [key, value] of Object.entries({ client_id: env.JAMENDO_CLIENT_ID, format: "json", imagesize: "500", ...params })) {
    url.searchParams.set(key, value);
  }
  // Problems such as a wrong client ID come back as a normal response.
  const result = await getJson<{ headers?: { status?: string }; results?: JamendoAlbum[] }>(url, "Jamendo");
  if (result.headers?.status !== "success") {
    throw new FreeMusicError("Jamendo refused the request. Check JAMENDO_CLIENT_ID in Cloudflare.");
  }
  return result.results ?? [];
}

async function searchJamendo(env: FreeEnv, query: string): Promise<FreeAlbum[]> {
  const common = { type: "album", limit: String(MAX_RESULTS), order: "popularity_total" };
  const lists = await Promise.all([
    jamendo(env, "albums/", { ...common, artist_name: query }),
    jamendo(env, "albums/", { ...common, namesearch: query }),
  ]);
  const byId = new Map(lists.flat().map((found) => [found.id, found]));
  return [...byId.values()].slice(0, MAX_RESULTS).map((found) => ({
    site: "jamendo",
    id: found.id,
    title: found.name,
    artist: found.artist_name ?? null,
    year: Number(found.releasedate?.slice(0, 4)) || null,
    detail: null,
    artUrl: found.image || null,
  }));
}

async function jamendoAlbum(env: FreeEnv, id: string): Promise<Album> {
  if (!JAMENDO_ID.test(id)) throw new BadRequest("Unexpected request.");
  const [found] = await jamendo(env, "albums/tracks/", { id, audioformat: "mp32" });
  if (!found) throw new FreeMusicError("Jamendo no longer has this album.");
  return album("jamendo", id, {
    title: found.name,
    artist: found.artist_name ?? null,
    year: Number(found.releasedate?.slice(0, 4)) || null,
    artUrl: found.image || null,
    page: `https://www.jamendo.com/album/${id}`,
    tracks: (found.tracks ?? []).flatMap((track) =>
      track.audio ? [{ title: track.name, number: Number(track.position) || null, disc: 1, url: track.audio }] : [],
    ),
  });
}

interface Found extends Pick<Album, "title" | "artist" | "year"> {
  artUrl: string | null;
  page: string;
  tracks: Pick<Track, "title" | "number" | "disc" | "url">[];
}

function album(site: FreeSite, id: string, { artUrl, page, tracks, ...names }: Found): Album {
  if (tracks.length === 0) throw new FreeMusicError("This recording has no songs a browser can play.");
  return {
    ...names,
    id: `${site}-${id}`,
    artUrls: artUrl ? [artUrl] : [],
    tracks: tracks.map((track, index) => ({ ...track, id: `${site}-${id}-${index}`, format: "MP3", playable: true })),
    download: null,
    free: { site, page },
    needsLookup: false,
    edited: false,
  };
}
