import { applyDetails, type AlbumDetails } from "../shared/details";
import type { AddDownloadRequest, AddDownloadResult, Album, FreeSite, Library, ReleaseSearchResult, Source } from "../shared/types";
import { lookUp, saveEdit, store, type AlbumsEnv } from "./albums";
import { authenticate, type AuthEnv } from "./auth";
import { isEasynewsConfigured, searchEasynews, streamEasynews, type EasynewsEnv } from "./easynews";
import { freeAlbum, FreeMusicError, searchFree, type FreeEnv } from "./free";
import { BadRequest, readBody } from "./input";
import { searchKnaben, type KnabenEnv } from "./knaben";
import { buildAlbums, sortAlbums } from "./library";
import { listener, type ListenerEnv } from "./listener";
import { getArtistDetail, LookupUnavailable, MusicBrainzError, searchCatalog } from "./musicbrainz";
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

export interface Env extends AuthEnv, TorboxEnv, AlbumsEnv, ListenerEnv, KnabenEnv, EasynewsEnv, FreeEnv {
  ASSETS: Pick<Fetcher, "fetch">;
}

const SOURCES: Source[] = ["torrents", "webdl", "usenet"];
const FILE_ROUTE = /^\/api\/files\/(torrents|webdl|usenet)\/(\d+)\/(\d+)$/;
const DOWNLOAD_ROUTE = /^\/api\/downloads\/(torrents|webdl|usenet)\/(\d+)$/;
const FREE_ALBUM_ROUTE = /^\/api\/free\/(archive|jamendo)\/([\w.-]+)$/;
const DISCOVER_ARTIST_ROUTE = /^\/api\/discover\/artists\/([^/]+)$/;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const isApi = url.pathname.startsWith("/api/");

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
      if (request.method !== "GET") return await change(request, url, env);

      if (url.pathname === "/api/library") {
        return json(await library(env, url.searchParams.has("fresh")));
      }
      if (url.pathname === "/api/discover/search") {
        const q = url.searchParams.get("q") ?? "";
        const rawType = url.searchParams.get("type") ?? "all";
        const type = rawType === "album" || rawType === "artist" ? rawType : "all";
        return json(await searchCatalog(env, q, type));
      }
      const artistMatch = url.pathname.match(DISCOVER_ARTIST_ROUTE);
      if (artistMatch) {
        return json(await getArtistDetail(env, decodeURIComponent(artistMatch[1]!)));
      }
      if (url.pathname === "/api/free") return json(await searchFree(env, url.searchParams.get("q") ?? ""));
      const free = url.pathname.match(FREE_ALBUM_ROUTE);
      if (free) return json(await freeAlbum(env, free[1] as FreeSite, free[2]!));
      if (url.pathname === "/api/search") {
        const q = url.searchParams.get("q") ?? "";
        const cachedOnly = url.searchParams.get("cachedOnly") === "true" || url.searchParams.get("cachedOnly") === "1";
        return json(await searchReleases(env, q, cachedOnly));
      }
      if (url.pathname === "/api/easynews/stream") {
        const target = url.searchParams.get("target") ?? "";
        return await streamEasynews(env, request, target);
      }

      const file = url.pathname.match(FILE_ROUTE);
      if (file) return await redirectToFile(env, file[1] as Source, file[2]!, file[3]!);
      const download = url.pathname.match(DOWNLOAD_ROUTE);
      if (download) return json({ url: await zipLink(env, download[1] as Source, download[2]!) });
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

async function change(request: Request, url: URL, env: Env): Promise<Response> {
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
    await store(env).addFreeAlbum(album);
    return json(album);
  }
  if (free && request.method === "DELETE") {
    await store(env).removeFreeAlbum(`${free[1]}-${free[2]}`);
    return noContent();
  }
  if (route === "POST /api/torbox/add") return await handleAddDownload(request, env);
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

async function savedFreeAlbums(env: Env): Promise<Album[]> {
  try {
    return await store(env).freeAlbums();
  } catch (error) {
    console.error("Couldn't read saved free albums", error);
    return [];
  }
}

async function library(env: Env, fresh: boolean): Promise<Library> {
  const [details, free, ...lists] = await Promise.all([
    savedDetails(env),
    savedFreeAlbums(env),
    ...SOURCES.map(async (source) => {
      try {
        return buildAlbums(source, await listItems(env, source, fresh));
      } catch (error) {
        // Non-Pro TorBox plans may reject the usenet endpoint; don't break the rest of the library.
        if (source === "usenet" && error instanceof TorboxError && error.code === "PLAN_RESTRICTED_FEATURE") {
          return [];
        }
        throw error;
      }
    }),
  ]);
  const albums = [...free, ...lists.flat()].map((album) => {
    const saved = details[album.id];
    return saved ? applyDetails(album, saved) : album;
  });
  return { albums: sortAlbums(albums) };
}

async function searchReleases(env: Env, query: string, cachedOnly: boolean): Promise<ReleaseSearchResult> {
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

  const [knabenResult, easynewsResult] = await Promise.allSettled([
    searchKnaben(env, trimmed),
    easynewsEnabled ? searchEasynews(env, trimmed) : Promise.resolve([]),
  ]);

  let torrents = knabenResult.status === "fulfilled" ? knabenResult.value : [];
  const easynews = easynewsResult.status === "fulfilled" ? easynewsResult.value : [];

  const hashes = torrents.map((t) => t.hash).filter((h): h is string => Boolean(h));
  let torboxCacheStatus: "ok" | "skipped" | "error" = "skipped";

  if (hashes.length > 0 && env.TORBOX_API_KEY) {
    try {
      const cachedMap = await checkCachedTorrents(env, hashes);
      torboxCacheStatus = "ok";
      torrents = torrents.map((t) => {
        const files = t.hash ? cachedMap.get(t.hash) : undefined;
        return files ? { ...t, cached: true, files } : t;
      });
    } catch (error) {
      console.error("TorBox cache check failed", error instanceof TorboxError ? error.code : error);
      torboxCacheStatus = "error";
    }
  }

  torrents.sort((a, b) => Number(b.cached) - Number(a.cached) || b.seeders - a.seeders);
  if (cachedOnly) {
    torrents = torrents.filter((t) => t.cached);
  }

  return {
    query: trimmed,
    torrents,
    easynews,
    sources: {
      knaben: knabenResult.status === "fulfilled" ? "ok" : "error",
      easynews: !easynewsEnabled ? "unconfigured" : easynewsResult.status === "fulfilled" ? "ok" : "error",
      torboxCache: torboxCacheStatus,
    },
  };
}

async function handleAddDownload(request: Request, env: Env): Promise<Response> {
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

function noContent(): Response {
  return new Response(null, { status: 204 });
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function problem(status: number, message: string): Response {
  return json({ error: message }, status);
}
