import type { Library, Source } from "../shared/types";
import { authenticate, type AuthEnv } from "./auth";
import { buildAlbums, sortAlbums } from "./library";
import { fileLink, listItems, TorboxError, zipLink, type TorboxEnv } from "./torbox";

export interface Env extends AuthEnv, TorboxEnv {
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
    if (request.method !== "GET") return problem(405, "Method not allowed.");

    try {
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
      throw error;
    }
    return problem(404, "Not found.");
  },
};

async function library(env: Env, fresh: boolean): Promise<Library> {
  const lists = await Promise.all(
    SOURCES.map(async (source) => buildAlbums(source, await listItems(env, source, fresh))),
  );
  return { albums: sortAlbums(lists.flat()) };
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
