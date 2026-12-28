import { applyDetails, type AlbumDetails } from "../shared/details";
import { parseEpub } from "../shared/epub";
import type {
  AddDownloadRequest,
  AddDownloadResult,
  Album,
  FreeSite,
  Library,
  ReleaseSearchResult,
  SavedEasynewsTrack,
  SaveEasynewsRequest,
  Source,
  UserProfile,
} from "../shared/types";
import { lookUp, profileStore, saveEdit, store, type AlbumsEnv } from "./albums";
import { searchApibay, type ApibayEnv } from "./apibay";
import { isSameBook, searchAudiobookTorrents, searchEpubTorrents, searchOpenLibrary } from "./audiobooks";
import {
  authenticate,
  createStremioLink,
  isLumenAuthEnabled,
  loginWithStremio,
  pollStremioLink,
  primaryAllowedEmail,
  SESSION_COOKIE,
  type AuthEnv,
} from "./auth";
import {
  getDeezerAlbumDetail,
  getDeezerArtistDetail,
  getRelatedAlbumsForArtist,
  isDeezerId,
  resolveTrackToAlbum,
  searchDeezerCatalog,
  type DeezerEnv,
} from "./deezer";
import {
  isEasynewsConfigured,
  resolveEasynewsDirectUrl,
  searchEasynews,
  streamEasynews,
  streamEasynewsDirect,
  validateEasynewsTarget,
  type EasynewsEnv,
} from "./easynews";
import { freeAlbum, FreeMusicError, searchFree, type FreeEnv } from "./free";
import { BadRequest, readBody } from "./input";
import { cleanSearchQuery, isVariousArtists, searchKnaben, type KnabenEnv } from "./knaben";
import {
  buildAlbums,
  buildEasynewsAlbums,
  collateAlbums,
  collectEpubs,
  linkEpubsToAudiobooks,
  sortAlbums,
} from "./library";
import { listener, type ListenerEnv } from "./listener";
import { extractChaptersFromUrl } from "./m4bChapters";
import { getAlbumDetail, getArtistDetail, LookupUnavailable, MusicBrainzError, searchCatalog } from "./musicbrainz";
import { ANDROID_APP, LATEST_APP } from "./releases";
import {
  checkCachedTorrents,
  createTorrent,
  createUsenetDownload,
  fileLink,
  listItems,
  TorboxError,
  zipLink,
  type TorboxEnv,
} from "./torbox";

export { ListenerStore } from "./listener-store";
export { LibraryStore } from "./store";

export interface Env extends AuthEnv, TorboxEnv, AlbumsEnv, ListenerEnv, KnabenEnv, ApibayEnv, EasynewsEnv, FreeEnv, DeezerEnv {
  ASSETS: Pick<Fetcher, "fetch">;
}

const SOURCES: Source[] = ["torrents", "webdl", "usenet"];
const FILE_ROUTE = /^\/api\/files\/(torrents|webdl|usenet)\/(\d+)\/(\d+)$/;
const CHAPTERS_ROUTE = /^\/api\/chapters\/(torrents|webdl|usenet)\/(\d+)\/(\d+)$/;
const DOWNLOAD_ROUTE = /^\/api\/downloads\/(torrents|webdl|usenet)\/(\d+)$/;
const FREE_ALBUM_ROUTE = /^\/api\/free\/(archive|jamendo)\/([\w.-]+)$/;
const DISCOVER_ARTIST_ROUTE = /^\/api\/discover\/artists\/([^/]+)$/;
const DISCOVER_ALBUM_ROUTE = /^\/api\/discover\/albums\/([^/]+)$/;
const EASYNEWS_TRACK_ROUTE = /^\/api\/easynews\/tracks\/([^/]+)$/;
const EASYNEWS_LIBRARY_DELETE_ROUTE = /^\/api\/easynews\/library\/([^/]+)$/;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const isApi = url.pathname.startsWith("/api/");

    // Lumen/Stremio sign-in & sign-out endpoints (before authenticate)
    if (url.pathname === "/api/auth/login") {
      if (request.method !== "POST") return problem(405, "Method not allowed.");
      if (request.headers.get("Origin") !== url.origin) return problem(403, "Not allowed from another site.");
      let body: { email?: unknown; password?: unknown };
      try {
        body = (await readBody(request)) as { email?: unknown; password?: unknown };
      } catch {
        return problem(400, "Enter your Lumen email and password.");
      }
      const email = typeof body.email === "string" ? body.email : "";
      const password = typeof body.password === "string" ? body.password : "";
      const result = await loginWithStremio(email, password, env);
      if (!result.ok) return problem(result.status, result.message);
      const secure = url.protocol === "https:" ? "; Secure" : "";
      const cookie = `${SESSION_COOKIE}=${encodeURIComponent(result.token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${secure}`;
      return new Response(JSON.stringify({ ok: true, token: result.token, email: result.email }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "Set-Cookie": cookie,
        },
      });
    }
    if (url.pathname === "/api/auth/logout") {
      if (request.method !== "POST") return problem(405, "Method not allowed.");
      if (request.headers.get("Origin") !== url.origin) return problem(403, "Not allowed from another site.");
      const secure = url.protocol === "https:" ? "; Secure" : "";
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "Set-Cookie": `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`,
        },
      });
    }
    if (url.pathname === "/api/auth/qr/create") {
      if (request.method !== "POST") return problem(405, "Method not allowed.");
      if (request.headers.get("Origin") !== url.origin) return problem(403, "Not allowed from another site.");
      const created = await createStremioLink(env);
      if (!created.ok) return problem(created.status, created.message);
      return json({ code: created.code, link: created.link, qrcode: created.qrcode });
    }
    if (url.pathname === "/api/auth/qr/poll") {
      if (request.method !== "POST") return problem(405, "Method not allowed.");
      if (request.headers.get("Origin") !== url.origin) return problem(403, "Not allowed from another site.");
      let body: { code?: unknown };
      try {
        body = (await readBody(request)) as { code?: unknown };
      } catch {
        return problem(400, "Missing pairing code.");
      }
      const polled = await pollStremioLink(typeof body.code === "string" ? body.code : "", env);
      if (!polled.ok) return problem(polled.status, polled.message);
      if (polled.status === "pending") return json({ status: "pending" });
      const secure = url.protocol === "https:" ? "; Secure" : "";
      const cookie = `${SESSION_COOKIE}=${encodeURIComponent(polled.token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${secure}`;
      return new Response(JSON.stringify({ status: "ok", token: polled.token, email: polled.email }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "Set-Cookie": cookie,
        },
      });
    }

    // When Lumen auth is enabled, serve the web UI assets so browsers can show the sign-in screen.
    if (!isApi && isLumenAuthEnabled(env)) {
      return env.ASSETS.fetch(request);
    }

    const auth = await authenticate(request, env);
    if (!auth.ok) {
      return isApi
        ? problem(auth.status, auth.message)
        : new Response(auth.message, { status: auth.status, headers: { "Cache-Control": "no-store" } });
    }
    if (!isApi) return env.ASSETS.fetch(request);

    try {
      // The sign-in cookie may be sent with other sites' requests, so only accept changes from our own pages.
      if (request.method !== "GET" && request.headers.get("Origin") !== url.origin) {
        return problem(403, "Not allowed from another site.");
      }
      const mine = await listener(request, url, env, auth.email);
      if (mine !== undefined) return mine === null ? noContent() : json(mine);
      if (request.method !== "GET") return await change(request, url, env, auth.email);

      if (url.pathname === "/api/app") return json(LATEST_APP);
      if (url.pathname === "/api/app/android") {
        return new Response(null, { status: 302, headers: { Location: ANDROID_APP, "Cache-Control": "no-store" } });
      }
      if (url.pathname === "/api/profile") {
        return json(profileFor(auth.email));
      }
      if (url.pathname === "/api/library") {
        const showAll = url.searchParams.get("scope") === "all";
        return json(await library(env, url.searchParams.has("fresh"), auth.email, showAll));
      }
      if (url.pathname === "/api/discover/search") {
        const q = url.searchParams.get("q") ?? "";
        const rawType = url.searchParams.get("type") ?? "all";
        const type = rawType === "album" || rawType === "artist" ? rawType : "all";
        const availableOnly = url.searchParams.get("availableOnly") === "1" || url.searchParams.get("availableOnly") === "true";
        return json(await discoverSearch(env, q, type, availableOnly));
      }
      if (url.pathname === "/api/discover/related") {
        const artist = url.searchParams.get("artist") ?? "";
        return json(await getRelatedAlbumsForArtist(env, artist).catch(() => ({ seed: artist, albums: [] })));
      }
      const artistMatch = url.pathname.match(DISCOVER_ARTIST_ROUTE);
      if (artistMatch) {
        const id = decodeURIComponent(artistMatch[1]!);
        return json(isDeezerId(id) ? await getDeezerArtistDetail(env, id) : await getArtistDetail(env, id));
      }
      const albumMatch = url.pathname.match(DISCOVER_ALBUM_ROUTE);
      if (albumMatch) {
        const id = decodeURIComponent(albumMatch[1]!);
        return json(isDeezerId(id) ? await getDeezerAlbumDetail(env, id) : await getAlbumDetail(env, id));
      }
      if (url.pathname === "/api/free") return json(await searchFree(env, url.searchParams.get("q") ?? ""));
      const free = url.pathname.match(FREE_ALBUM_ROUTE);
      if (free) return json(await freeAlbum(env, free[1] as FreeSite, free[2]!));
      if (url.pathname === "/api/audiobooks/search") {
        const q = url.searchParams.get("q") ?? "";
        const availableOnly = url.searchParams.get("availableOnly") === "1" || url.searchParams.get("availableOnly") === "true";
        return json(await searchAudiobooks(env, q, availableOnly));
      }
      if (url.pathname === "/api/epub/search") {
        const q = url.searchParams.get("q") ?? "";
        return json(await searchEpubs(env, q));
      }
      if (url.pathname === "/api/epub/parse") {
        const path = url.searchParams.get("path") ?? "";
        return json(await parseTorboxEpub(env, path));
      }
      if (url.pathname === "/api/search") {
        const q = url.searchParams.get("q") ?? "";
        const cachedOnly = url.searchParams.get("cachedOnly") === "true" || url.searchParams.get("cachedOnly") === "1";
        return json(
          await searchReleases(env, q, cachedOnly, {
            artist: url.searchParams.get("artist") ?? undefined,
            album: url.searchParams.get("album") ?? undefined,
            track: url.searchParams.get("track") ?? undefined,
          }),
        );
      }
      if (url.pathname === "/api/easynews/stream") {
        const target = url.searchParams.get("target") ?? "";
        return await streamEasynews(env, request, target);
      }
      const easynewsTrackMatch = url.pathname.match(EASYNEWS_TRACK_ROUTE);
      if (easynewsTrackMatch) {
        const res = await streamSavedEasynewsTrack(env, request, decodeURIComponent(easynewsTrackMatch[1]!), auth.email);
        if (url.searchParams.get("download") === "1" && res.ok) {
          return withAttachment(res, url.searchParams.get("name") || "track.mp3");
        }
        return res;
      }

      const file = url.pathname.match(FILE_ROUTE);
      if (file) {
        if (url.searchParams.get("download") === "1") {
          return await downloadFileAttachment(
            env,
            file[1] as Source,
            file[2]!,
            file[3]!,
            url.searchParams.get("name") || "audio",
          );
        }
        return await redirectToFile(env, file[1] as Source, file[2]!, file[3]!);
      }
      const chaptersMatch = url.pathname.match(CHAPTERS_ROUTE);
      if (chaptersMatch) {
        const link = await fileLink(env, chaptersMatch[1] as Source, chaptersMatch[2]!, chaptersMatch[3]!);
        const chapters = await extractChaptersFromUrl(link).catch(() => []);
        return json({ chapters });
      }
      const download = url.pathname.match(DOWNLOAD_ROUTE);
      if (download) {
        const link = await zipLink(env, download[1] as Source, download[2]!);
        if (url.searchParams.get("direct") === "1") {
          return await proxyAttachment(link, url.searchParams.get("name") || "album.zip");
        }
        return json({ url: link });
      }
    } catch (error) {
      if (error instanceof TorboxError) {
        console.error("TorBox request failed", error.code);
        const status =
          error.code === "ITEM_NOT_FOUND"
            ? 404
            : error.code === "RATE_LIMIT_EXCEEDED"
              ? 429
              : 502;
        return problem(status, error.message);
      }
      if (error instanceof FreeMusicError) return problem(502, error.message);
      if (error instanceof MusicBrainzError) {
        return problem(error.status, error.message);
      }
      if (error instanceof LookupUnavailable) {
        console.warn("MusicBrainz lookup failed", error.message);
        return problem(503, "Album lookups are busy. They'll carry on later.");
      }
      if (error instanceof BadRequest) return problem(400, error.message);
      throw error;
    }
    return problem(404, "Not found.");
  },
};

function profileFor(email: string): UserProfile {
  const local = email.split("@")[0] ?? email;
  const words = local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  const name = words.join(" ") || email;
  const initials = words
    .slice(0, 2)
    .map((w) => w[0] ?? "")
    .join("")
    .toUpperCase() || email.slice(0, 1).toUpperCase();
  return { email: email.toLowerCase(), name, initials };
}

async function change(request: Request, url: URL, env: Env, email: string): Promise<Response> {
  const route = `${request.method} ${url.pathname}`;
  if (route === "POST /api/albums/lookup") return json(await lookUp(env, await readBody(request)));
  if (route === "PUT /api/albums/details") return json(await saveEdit(env, await readBody(request)));
  if (route === "DELETE /api/albums/details") {
    await store(env).remove(url.searchParams.get("id") ?? "");
    return noContent();
  }
  const free = url.pathname.match(FREE_ALBUM_ROUTE);
  if (free && request.method === "PUT") {
    const album = await freeAlbum(env, free[1] as FreeSite, free[2]!);
    await profileStore(env, email).addFreeAlbum(album);
    return json(album);
  }
  if (free && request.method === "DELETE") {
    await profileStore(env, email).removeFreeAlbum(`${free[1]}-${free[2]}`);
    return noContent();
  }
  if (route === "POST /api/torbox/add") return await handleAddDownload(request, env, email);
  if (route === "POST /api/easynews/library") return await handleSaveEasynewsTrack(request, env, email);
  if (request.method === "DELETE") {
    const match = url.pathname.match(EASYNEWS_LIBRARY_DELETE_ROUTE);
    if (match) {
      await profileStore(env, email).removeEasynewsTrack(decodeURIComponent(match[1]!));
      return noContent();
    }
  }
  return problem(405, "Method not allowed.");
}

async function savedDetails(env: Env): Promise<Record<string, AlbumDetails>> {
  try {
    return await store(env).all();
  } catch (error) {
    // Music should still play when the saved names can't be read.
    console.error("Couldn't read saved album details", error);
    return {};
  }
}

async function savedEasynewsTracks(env: Env, email: string): Promise<SavedEasynewsTrack[]> {
  try {
    const s = profileStore(env, email) as { listEasynewsTracks?: () => Promise<SavedEasynewsTrack[]> };
    return s.listEasynewsTracks ? await s.listEasynewsTracks() : [];
  } catch (error) {
    console.error("Couldn't read saved Easynews tracks", error);
    return [];
  }
}

async function savedFreeAlbums(env: Env, email: string): Promise<Album[]> {
  try {
    const s = profileStore(env, email) as { freeAlbums?: () => Promise<Album[]> };
    return s.freeAlbums ? await s.freeAlbums() : [];
  } catch (error) {
    console.error("Couldn't read saved free albums", error);
    return [];
  }
}

async function savedItemOwners(env: Env): Promise<Record<string, string>> {
  try {
    const s = store(env) as { getItemOwners?: () => Promise<Record<string, string>> };
    return s.getItemOwners ? await s.getItemOwners() : {};
  } catch (error) {
    console.error("Couldn't read item owners", error);
    return {};
  }
}

async function handleSaveEasynewsTrack(request: Request, env: Env, email: string): Promise<Response> {
  const body = (await readBody(request)) as Partial<SaveEasynewsRequest>;
  const id = typeof body.id === "string" ? body.id.trim() : "";
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const filename = typeof body.filename === "string" ? body.filename.trim() : "";
  const format = typeof body.format === "string" ? body.format.trim().toUpperCase() : "";
  const targetToken = typeof body.targetToken === "string" ? body.targetToken.trim() : "";

  if (!id || !title || !filename || !format || !targetToken) {
    return problem(400, "Missing required Easynews track fields.");
  }
  const directUrl = validateEasynewsTarget(targetToken, env);
  if (!directUrl) {
    return problem(400, "Invalid Easynews target URL.");
  }

  const track: SavedEasynewsTrack = {
    id,
    title,
    artist: typeof body.artist === "string" ? body.artist.trim() || null : null,
    album: typeof body.album === "string" && body.album.trim() ? body.album.trim() : "Easynews Tracks",
    year: typeof body.year === "number" ? body.year : null,
    artUrl: typeof body.artUrl === "string" ? body.artUrl.trim() || null : null,
    filename,
    format,
    sizeBytes: typeof body.sizeBytes === "number" ? body.sizeBytes : 0,
    duration: typeof body.duration === "string" ? body.duration : null,
    directUrl,
    addedAt: Date.now(),
  };
  await profileStore(env, email).saveEasynewsTrack(track);
  return json({ ok: true, track }, 201);
}

async function streamSavedEasynewsTrack(
  env: Env,
  request: Request,
  trackId: string,
  email: string,
): Promise<Response> {
  if (!isEasynewsConfigured(env)) {
    return problem(503, "Easynews is not configured on this server.");
  }
  const ps = profileStore(env, email);
  const track = await ps.getEasynewsTrack(trackId);
  if (!track) return problem(404, "Saved Easynews track not found.");

  const firstTry = await streamEasynewsDirect(env, request, track.directUrl);
  if (firstTry !== "expired") return firstTry;

  // Auto-refresh expired Easynews URL by re-searching for the file hash/name.
  const freshUrl = await resolveEasynewsDirectUrl(env, track.id, track.filename);
  if (!freshUrl) return problem(404, "Easynews track is no longer available.");
  await ps.saveEasynewsTrack({ ...track, directUrl: freshUrl });

  const retry = await streamEasynewsDirect(env, request, freshUrl);
  if (retry === "expired") return problem(502, "Easynews stream failed after refresh.");
  return retry;
}

async function savedProfileItems(env: Env, email: string): Promise<Record<string, string>> {
  try {
    const s = profileStore(env, email) as { getItemOwners?: () => Promise<Record<string, string>> };
    return s.getItemOwners ? await s.getItemOwners() : {};
  } catch (error) {
    console.error("Couldn't read profile items", error);
    return {};
  }
}

async function library(env: Env, fresh: boolean, email: string, showAll = false): Promise<Library> {
  const me = email.toLowerCase();
  const [details, owners, myItems, free, easynewsTracks, ...sourceResults] = await Promise.all([
    savedDetails(env),
    savedItemOwners(env),
    savedProfileItems(env, email),
    savedFreeAlbums(env, email),
    savedEasynewsTracks(env, email),
    ...SOURCES.map(async (source) => {
      try {
        const items = await listItems(env, source, fresh);
        return { albums: buildAlbums(source, items), epubs: collectEpubs(source, items) };
      } catch (error) {
        // Non-Pro TorBox plans may reject the usenet endpoint; don't break the rest of the library.
        if (source === "usenet" && error instanceof TorboxError && error.code === "PLAN_RESTRICTED_FEATURE") {
          return { albums: [], epubs: [] };
        }
        throw error;
      }
    }),
  ]);

  const primary = primaryAllowedEmail(env);
  const torboxAlbums = sourceResults.flatMap((r) => r.albums).filter((album) => {
    if (showAll) return true;
    const match = album.id.match(/^(torrents|webdl|usenet)-(\d+)-/);
    if (!match) return true;
    const key = `${match[1]}-${match[2]}`;
    if (myItems[key] || owners[key] === me) return true;
    // Pre-existing unclaimed TorBox items belong to the primary account (first email in ALLOWED_EMAILS).
    return !owners[key] && primary !== null && me === primary;
  });
  const torboxEpubs = sourceResults.flatMap((r) => r.epubs);

  const rawAlbums = [...free, ...torboxAlbums, ...buildEasynewsAlbums(easynewsTracks)].map((album) => {
    const saved = details[album.id];
    const staleBookMatch =
      saved?.kind === "match" &&
      (album.kind === "audiobook" || saved.mediaKind === "audiobook") &&
      !isSameBook(album.title, saved.title);
    return saved && !staleBookMatch ? applyDetails(album, saved) : album;
  });
  return { albums: sortAlbums(linkEpubsToAudiobooks(collateAlbums(rawAlbums), torboxEpubs)) };
}

async function searchEpubs(env: Env, query: string) {
  const trimmed = query.trim();
  if (!trimmed) return { query: trimmed, torrents: [] };
  const raw = await searchEpubTorrents(env, trimmed).catch(() => []);
  const hashes = raw.map((t) => t.hash).filter((h): h is string => Boolean(h));
  let cachedMap = new Map<string, import("../shared/types").CachedFile[]>();
  if (hashes.length > 0 && env.TORBOX_API_KEY) {
    try {
      cachedMap = await checkCachedTorrents(env, hashes);
    } catch {
      // Cache check is best-effort.
    }
  }
  const torrents = raw
    .map((t) => {
      const files = t.hash ? cachedMap.get(t.hash.toLowerCase()) : undefined;
      return {
        ...t,
        cached: Boolean(files),
        files: files ?? [],
        format: files?.some((f) => /\.epub$/i.test(f.name)) ? "EPUB" : t.format,
      };
    })
    .filter((t) => !t.cached || t.files.length === 0 || t.files.some((f) => /\.epub$/i.test(f.name)))
    .sort((a, b) => Number(b.cached) - Number(a.cached) || b.seeders - a.seeders)
    .slice(0, 20);
  return { query: trimmed, torrents };
}

async function parseTorboxEpub(env: Env, path: string) {
  const match = path.match(FILE_ROUTE);
  if (!match) throw new BadRequest("Invalid EPUB file path.");
  const link = await fileLink(env, match[1] as Source, match[2]!, match[3]!);
  const res = await fetch(link, { signal: AbortSignal.timeout(25_000) });
  if (!res.ok) throw new TorboxError("UNREACHABLE", "Couldn't download the EPUB from TorBox.");
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > 25 * 1024 * 1024) {
    throw new BadRequest("This EPUB is too large (over 25 MB) to parse on the server. Import it locally instead.");
  }
  const buffer = await res.arrayBuffer();
  return await parseEpub(buffer);
}

const SOURCE_STOPWORDS = new Set([
  "the", "and", "for", "with", "from", "feat", "ft", "remastered", "remaster", "deluxe",
  "edition", "version", "single", "album", "flac", "mp3", "320", "24bit", "audiobook", "unabridged",
  "abridged", "explicit", "clean", "bonus", "track", "tracks", "disc", "cd",
]);

function sourceTokens(text: string): Set<string> {
  const words = text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !SOURCE_STOPWORDS.has(w));
  return new Set(words);
}

function buildSourceCorpus(
  torrents: import("../shared/types").TorrentRelease[],
  easynews: import("../shared/types").EasynewsRelease[],
): Set<string>[] {
  const entries: Set<string>[] = [];
  for (const t of torrents) {
    const base = sourceTokens(t.title);
    if (base.size > 0) entries.push(base);
    for (const f of t.files ?? []) {
      const ft = sourceTokens(`${t.title} ${f.name}`);
      if (ft.size > 0) entries.push(ft);
    }
  }
  for (const e of easynews) {
    const et = sourceTokens(`${e.filename} ${e.title}`);
    if (et.size > 0) entries.push(et);
  }
  return entries;
}

function matchesSourceCorpus(title: string, artist: string | null, corpus: Set<string>[]): boolean {
  if (corpus.length === 0) return false;
  const titleWords = [...sourceTokens(title)];
  if (titleWords.length === 0) return false;
  const artistWords = artist ? [...sourceTokens(artist)] : [];
  const needed = Math.max(1, Math.ceil(titleWords.length * 0.65));

  for (const entry of corpus) {
    let hits = 0;
    for (const w of titleWords) {
      if (entry.has(w)) hits += 1;
    }
    if (hits < needed) continue;
    // For short 1-2 word titles, require at least one artist token match when artist is known.
    if (titleWords.length <= 2 && artistWords.length > 0) {
      if (!artistWords.some((a) => entry.has(a))) continue;
    }
    return true;
  }
  return false;
}

async function discoverSearch(
  env: Env,
  query: string,
  type: "all" | "album" | "artist",
  availableOnly = false,
) {
  const catalogPromise = (async () => {
    try {
      const dz = await searchDeezerCatalog(env, query, type);
      if (dz.albums.length > 0 || dz.artists.length > 0 || (dz.tracks?.length ?? 0) > 0) return dz;
    } catch (error) {
      console.warn("Deezer catalog search failed, falling back to MusicBrainz", error);
    }
    return await searchCatalog(env, query, type);
  })();

  if (!availableOnly || !query.trim()) {
    return await catalogPromise;
  }

  const [catalog, releases] = await Promise.all([
    catalogPromise,
    searchReleases(env, query, false).catch(() => null),
  ]);
  if (!releases) return catalog;

  const corpus = buildSourceCorpus(releases.torrents, releases.easynews);
  return {
    ...catalog,
    albums: catalog.albums.filter((a) => matchesSourceCorpus(a.title, a.artist, corpus)),
    tracks: (catalog.tracks ?? []).filter(
      (t) => matchesSourceCorpus(t.title, t.artist, corpus) || matchesSourceCorpus(t.album, t.artist, corpus),
    ),
  };
}

async function searchAudiobooks(env: Env, query: string, availableOnly = false) {
  const trimmed = query.trim();
  if (!trimmed) return { query: trimmed, books: [], torrents: [], easynews: [] };

  const easynewsEnabled = isEasynewsConfigured(env);
  const [booksRes, torrentsRes, easynewsRes] = await Promise.allSettled([
    searchOpenLibrary(trimmed),
    searchAudiobookTorrents(env, trimmed),
    easynewsEnabled ? searchEasynews(env, `${trimmed} audiobook`, 20) : Promise.resolve([]),
  ]);

  let books = booksRes.status === "fulfilled" ? booksRes.value : [];
  let torrents = torrentsRes.status === "fulfilled" ? torrentsRes.value : [];
  const easynews = easynewsRes.status === "fulfilled" ? easynewsRes.value : [];

  const hashes = torrents.map((t) => t.hash).filter((h): h is string => Boolean(h));
  if (hashes.length > 0 && env.TORBOX_API_KEY) {
    try {
      const cachedMap = await checkCachedTorrents(env, hashes);
      torrents = torrents.map((t) => {
        const files = t.hash ? cachedMap.get(t.hash) : undefined;
        return files ? { ...t, cached: true, files } : t;
      });
    } catch {
      // Proceed without cache badges if TorBox checkcached fails.
    }
  }

  torrents.sort((a, b) => Number(b.cached) - Number(a.cached) || b.seeders - a.seeders);
  if (availableOnly) {
    const corpus = buildSourceCorpus(torrents, easynews);
    books = books.filter((b) => matchesSourceCorpus(b.title, b.author, corpus));
  }
  return { query: trimmed, books, torrents, easynews };
}

interface SearchHints {
  artist?: string;
  album?: string;
  track?: string;
}

const FORMAT_QUALITY: Record<string, number> = {
  FLAC: 100,
  ALAC: 95,
  WAV: 90,
  OPUS: 75,
  M4A: 70,
  AAC: 70,
  OGG: 65,
  MP3: 60,
};

function fileListMatchesTrack(files: Array<{ name: string }>, track: string): boolean {
  const tokens = cleanSearchQuery(track)
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  if (tokens.length === 0) return false;
  return files.some((f) => {
    const lower = f.name.toLowerCase();
    return tokens.every((tok) => lower.includes(tok));
  });
}

async function queryTorrentSources(
  env: Env,
  queries: string[],
): Promise<{ torrents: import("../shared/types").TorrentRelease[]; knabenOk: boolean }> {
  const uniqueQueries = [...new Set(queries.map((q) => cleanSearchQuery(q)).filter(Boolean))].slice(0, 3);
  const settled = await Promise.allSettled(
    uniqueQueries.flatMap((q) => [
      searchKnaben(env, q, 40).then((items) => ({ source: "knaben" as const, items })),
      searchApibay(env, q, 30).then((items) => ({ source: "apibay" as const, items })),
    ]),
  );

  let knabenOk = false;
  const byKey = new Map<string, import("../shared/types").TorrentRelease>();

  for (const res of settled) {
    if (res.status !== "fulfilled") continue;
    if (res.value.source === "knaben") knabenOk = true;
    for (const item of res.value.items) {
      const key = item.hash ?? item.id;
      const existing = byKey.get(key);
      if (!existing || item.seeders > existing.seeders) {
        byKey.set(key, item);
      }
    }
  }

  return { torrents: [...byKey.values()], knabenOk };
}

async function searchReleases(
  env: Env,
  query: string,
  cachedOnly: boolean,
  hints: SearchHints = {},
): Promise<ReleaseSearchResult> {
  const trimmed = query.trim();
  const easynewsEnabled = isEasynewsConfigured(env);
  if (!trimmed) {
    return {
      query: trimmed,
      torrents: [],
      easynews: [],
      sources: {
        knaben: "ok",
        easynews: easynewsEnabled ? "ok" : "unconfigured",
        torboxCache: "skipped",
      },
    };
  }

  // If no explicit artist/album was provided, try resolving a song title to its parent album via Deezer
  // so we search for the album torrent (torrents are almost always albums, not single tracks).
  let artist = hints.artist?.trim() || "";
  let album = hints.album?.trim() || "";
  let track = hints.track?.trim() || "";
  if (!artist && !album) {
    const resolved = await resolveTrackToAlbum(env, trimmed);
    if (resolved) {
      artist = resolved.artist;
      album = resolved.album;
      if (!track) track = resolved.track;
    }
  }
  if (isVariousArtists(artist)) artist = "";

  const cleanAlbum = album ? cleanSearchQuery(album) : "";
  const isSoundtrack = /soundtrack|motion picture|original cast|broadway|\bost\b/i.test(album || trimmed);

  const candidateQueries: string[] = [];
  if (artist && cleanAlbum) {
    candidateQueries.push(`${artist} ${cleanAlbum}`);
  } else if (cleanAlbum) {
    if (isSoundtrack) candidateQueries.push(`${cleanAlbum} soundtrack`);
    candidateQueries.push(cleanAlbum);
  }
  candidateQueries.push(trimmed);

  const [{ torrents: initialTorrents, knabenOk }, easynewsResult] = await Promise.all([
    queryTorrentSources(env, candidateQueries),
    easynewsEnabled ? Promise.allSettled([searchEasynews(env, trimmed)]).then((r) => r[0]!) : Promise.resolve({ status: "fulfilled" as const, value: [] }),
  ]);

  let torrents = initialTorrents;
  const easynews = easynewsResult.status === "fulfilled" ? easynewsResult.value : [];

  let torboxCacheStatus: "ok" | "skipped" | "error" = "skipped";
  const applyCacheCheck = async (list: import("../shared/types").TorrentRelease[]) => {
    const hashes = list.map((t) => t.hash).filter((h): h is string => Boolean(h));
    if (hashes.length === 0 || !env.TORBOX_API_KEY) return list;
    try {
      const cachedMap = await checkCachedTorrents(env, hashes);
      torboxCacheStatus = "ok";
      return list.map((t) => {
        const files = t.hash ? cachedMap.get(t.hash) : undefined;
        if (!files) return t;
        return {
          ...t,
          cached: true,
          files,
          matchedTrack: track ? fileListMatchesTrack(files, track) : undefined,
        };
      });
    } catch (error) {
      console.error("TorBox cache check failed", error instanceof TorboxError ? error.code : error);
      torboxCacheStatus = "error";
      return list;
    }
  };

  torrents = await applyCacheCheck(torrents);

  // Discography fallback: if nothing is cached on TorBox yet and we know the artist,
  // check "<artist> discography" and "<artist> flac" so cached discographies surface.
  if (artist && env.TORBOX_API_KEY && !torrents.some((t) => t.cached)) {
    const { torrents: extra } = await queryTorrentSources(env, [`${artist} discography`, `${artist} flac`]);
    const existingHashes = new Set(torrents.map((t) => t.hash ?? t.id));
    const freshExtra = extra.filter((t) => !existingHashes.has(t.hash ?? t.id));
    if (freshExtra.length > 0) {
      const checkedExtra = await applyCacheCheck(freshExtra);
      torrents = [...torrents, ...checkedExtra];
    }
  }

  torrents.sort((a, b) => {
    const trackDiff = Number(Boolean(b.matchedTrack)) - Number(Boolean(a.matchedTrack));
    if (trackDiff !== 0) return trackDiff;
    const cacheDiff = Number(b.cached) - Number(a.cached);
    if (cacheDiff !== 0) return cacheDiff;
    const fmtDiff =
      (FORMAT_QUALITY[(b.format ?? "").toUpperCase()] ?? 30) -
      (FORMAT_QUALITY[(a.format ?? "").toUpperCase()] ?? 30);
    if (a.cached && b.cached && fmtDiff !== 0) return fmtDiff;
    return b.seeders - a.seeders;
  });

  if (cachedOnly) {
    torrents = torrents.filter((t) => t.cached);
  }

  return {
    query: trimmed,
    torrents,
    easynews,
    sources: {
      knaben: knabenOk ? "ok" : "error",
      easynews: !easynewsEnabled ? "unconfigured" : easynewsResult.status === "fulfilled" ? "ok" : "error",
      torboxCache: torboxCacheStatus,
    },
  };
}

async function handleAddDownload(request: Request, env: Env, email: string): Promise<Response> {
  const body = (await readBody(request)) as Partial<AddDownloadRequest>;

  if (body.type === "torrent") {
    const magnet = typeof body.magnet === "string" ? body.magnet.trim() : "";
    if (!magnet.startsWith("magnet:?")) {
      return problem(400, "A valid magnet link is required.");
    }
    const created = await createTorrent(env, {
      magnet,
      name: typeof body.name === "string" ? body.name.trim() || undefined : undefined,
      onlyIfCached: body.onlyIfCached === true,
    });
    if (created.id !== null) {
      const key = `torrents-${created.id}`;
      const ps = profileStore(env, email) as { claimItem?: (k: string, e: string) => Promise<void> };
      const hs = store(env) as { claimItem?: (k: string, e: string) => Promise<void> };
      await Promise.all([ps.claimItem?.(key, email), hs.claimItem?.(key, email)]);
    }
    const result: AddDownloadResult = {
      ok: true,
      source: "torrents",
      id: created.id,
      hash: created.hash,
      detail: created.detail,
    };
    return json(result, 201);
  }

  if (body.type === "usenet") {
    const link = typeof body.link === "string" ? body.link.trim() : "";
    if (!/^https?:\/\//i.test(link)) {
      return problem(400, "A valid NZB link is required.");
    }
    const created = await createUsenetDownload(env, {
      link,
      name: typeof body.name === "string" ? body.name.trim() || undefined : undefined,
      onlyIfCached: body.onlyIfCached === true,
    });
    if (created.id !== null) {
      const key = `usenet-${created.id}`;
      const ps = profileStore(env, email) as { claimItem?: (k: string, e: string) => Promise<void> };
      const hs = store(env) as { claimItem?: (k: string, e: string) => Promise<void> };
      await Promise.all([ps.claimItem?.(key, email), hs.claimItem?.(key, email)]);
    }
    const result: AddDownloadResult = {
      ok: true,
      source: "usenet",
      id: created.id,
      hash: created.hash,
      detail: created.detail,
    };
    return json(result, 201);
  }

  return problem(400, 'Field "type" must be "torrent" or "usenet".');
}

async function redirectToFile(env: Env, source: Source, itemId: string, fileId: string): Promise<Response> {
  const link = await fileLink(env, source, itemId, fileId);
  return new Response(null, {
    status: 302,
    // Links work for about three hours, so seeking and replaying can reuse one for an hour.
    headers: { Location: link, "Cache-Control": "private, max-age=3600", "Referrer-Policy": "no-referrer" },
  });
}

function safeFilename(name: string): string {
  return name.replace(/[\\/:*?"<>|\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 140) || "download";
}

function withAttachment(res: Response, filename: string): Response {
  const headers = new Headers(res.headers);
  const safe = safeFilename(filename);
  headers.set("Content-Disposition", `attachment; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(safe)}`);
  headers.set("Cache-Control", "no-store");
  return new Response(res.body, { status: res.status, headers });
}

async function proxyAttachment(url: string, filename: string): Promise<Response> {
  const upstream = await fetch(url);
  if (!upstream.ok || !upstream.body) {
    throw new TorboxError("UNREACHABLE", "Couldn't download this file from TorBox.");
  }
  const headers = new Headers();
  const type = upstream.headers.get("Content-Type");
  const len = upstream.headers.get("Content-Length");
  headers.set("Content-Type", type || "application/octet-stream");
  if (len) headers.set("Content-Length", len);
  const safe = safeFilename(filename);
  headers.set("Content-Disposition", `attachment; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(safe)}`);
  headers.set("Cache-Control", "no-store");
  return new Response(upstream.body, { status: 200, headers });
}

async function downloadFileAttachment(
  env: Env,
  source: Source,
  itemId: string,
  fileId: string,
  filename: string,
): Promise<Response> {
  const link = await fileLink(env, source, itemId, fileId);
  return await proxyAttachment(link, filename);
}

function noContent(): Response {
  return new Response(null, { status: 204 });
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function problem(status: number, message: string): Response {
  return json({ error: message }, status);
}
