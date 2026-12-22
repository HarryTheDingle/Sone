import { applyDetails, type AlbumDetails } from "../shared/details";
import type { Library, Source } from "../shared/types";
import { lookUp, saveEdit, store, type AlbumsEnv } from "./albums";
import { authenticate, type AuthEnv } from "./auth";
import { buildAlbums, sortAlbums } from "./library";
import { BadRequest, readBody } from "./input";
import { listener, type ListenerEnv } from "./listener";
import { LookupUnavailable } from "./musicbrainz";
import { fileLink, listItems, TorboxError, zipLink, type TorboxEnv } from "./torbox";

export { ListenerStore } from "./listener-store";
export { LibraryStore } from "./store";

export interface Env extends AuthEnv, TorboxEnv, AlbumsEnv, ListenerEnv {
  ASSETS: Pick<Fetcher, "fetch">;
}

const SOURCES: Source[] = ["torrents", "webdl"];
const FILE_ROUTE = /^\/api\/files\/(torrents|webdl)\/(\d+)\/(\d+)$/;
const DOWNLOAD_ROUTE = /^\/api\/downloads\/(torrents|webdl)\/(\d+)$/;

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
      const file = url.pathname.match(FILE_ROUTE);
      if (file) return await redirectToFile(env, file[1] as Source, file[2]!, file[3]!);
      const download = url.pathname.match(DOWNLOAD_ROUTE);
      if (download) return json({ url: await zipLink(env, download[1] as Source, download[2]!) });
    } catch (error) {
      if (error instanceof TorboxError) {
        console.error("TorBox request failed", error.code);
        return problem(error.code === "ITEM_NOT_FOUND" ? 404 : 502, error.message);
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

async function library(env: Env, fresh: boolean): Promise<Library> {
  const [details, ...lists] = await Promise.all([
    savedDetails(env),
    ...SOURCES.map(async (source) => buildAlbums(source, await listItems(env, source, fresh))),
  ]);
  const albums = lists.flat().map((album) => {
    const saved = details[album.id];
    return saved ? applyDetails(album, saved) : album;
  });
  return { albums: sortAlbums(albums) };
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
