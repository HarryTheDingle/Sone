import type { AddDownloadRequest, AddDownloadResult, Library, ReleaseSearchResult, Source } from "../shared/types";
import { authenticate, type AuthEnv } from "./auth";
import { isEasynewsConfigured, searchEasynews, streamEasynews, type EasynewsEnv } from "./easynews";
import { searchKnaben, type KnabenEnv } from "./knaben";
import { buildAlbums, sortAlbums } from "./library";
import { getArtistDetail, MusicBrainzError, searchCatalog, type MusicBrainzEnv } from "./musicbrainz";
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

export interface Env extends AuthEnv, TorboxEnv, MusicBrainzEnv, KnabenEnv, EasynewsEnv {
  ASSETS: Pick<Fetcher, "fetch">;
}

const SOURCES: Source[] = ["torrents", "webdl", "usenet"];
const FILE_ROUTE = /^\/api\/files\/(torrents|webdl|usenet)\/(\d+)\/(\d+)$/;
const DOWNLOAD_ROUTE = /^\/api\/downloads\/(torrents|webdl|usenet)\/(\d+)$/;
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
      if (request.method === "POST") {
        if (url.pathname === "/api/torbox/add") {
          return await handleAddDownload(request, env);
        }
        return problem(405, "Method not allowed.");
      }

      if (request.method !== "GET") return problem(405, "Method not allowed.");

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
      if (error instanceof MusicBrainzError) {
        return problem(error.status, error.message);
      }
      throw error;
    }
    return problem(404, "Not found.");
  },
};

async function library(env: Env, fresh: boolean): Promise<Library> {
  const lists = await Promise.all(
    SOURCES.map(async (source) => {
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
  );
  return { albums: sortAlbums(lists.flat()) };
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
  let body: Partial<AddDownloadRequest>;
  try {
    body = (await request.json()) as Partial<AddDownloadRequest>;
  } catch {
    return problem(400, "Request body must be valid JSON.");
  }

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

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function problem(status: number, message: string): Response {
  return json({ error: message }, status);
}
