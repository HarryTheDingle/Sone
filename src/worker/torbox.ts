import type { Source } from "../shared/types";

export interface TorboxEnv {
  TORBOX_API_KEY?: string;
  /** Overridden by the demo server. */
  TORBOX_API_URL?: string;
}

export interface TorboxFile {
  id: number;
  name: string;
  short_name?: string | null;
}

export interface TorboxItem {
  id: number;
  name: string;
  download_finished?: boolean;
  download_present?: boolean;
  files?: TorboxFile[] | null;
}

interface Envelope<T> {
  success: boolean;
  error: string | null;
  data: T | null;
}

const ID_PARAM: Record<Source, string> = { torrents: "torrent_id", webdl: "web_id" };
const PAGE_SIZE = 1000;

export class TorboxError extends Error {
  constructor(readonly code: string) {
    super(describe(code));
  }
}

function describe(code: string): string {
  switch (code) {
    case "NO_KEY":
      return "Add your TorBox API key in Cloudflare as TORBOX_API_KEY.";
    case "NO_AUTH":
    case "BAD_TOKEN":
    case "AUTH_ERROR":
      return "TorBox didn't accept the API key. Check TORBOX_API_KEY in Cloudflare.";
    case "ITEM_NOT_FOUND":
      return "TorBox no longer has this file.";
    default:
      return "TorBox isn't responding properly. Try again in a minute.";
  }
}

// Errors only ever carry TorBox's code: request URLs can contain the API key.
async function call<T>(env: TorboxEnv, path: string, params: Record<string, string>): Promise<T | null> {
  if (!env.TORBOX_API_KEY) throw new TorboxError("NO_KEY");
  const url = new URL(`/v1/api/${path}`, env.TORBOX_API_URL ?? "https://api.torbox.app");
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);

  let body: Envelope<T>;
  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${env.TORBOX_API_KEY}` },
      signal: AbortSignal.timeout(20_000),
    });
    body = await response.json();
  } catch {
    throw new TorboxError("UNREACHABLE");
  }
  if (!body?.success) throw new TorboxError(body?.error ?? "UNKNOWN_ERROR");
  return body.data;
}

export async function listItems(env: TorboxEnv, source: Source, fresh: boolean): Promise<TorboxItem[]> {
  const items: TorboxItem[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const page =
      (await call<TorboxItem[]>(env, `${source}/mylist`, {
        limit: String(PAGE_SIZE),
        offset: String(offset),
        ...(fresh && { bypass_cache: "true" }),
      })) ?? [];
    items.push(...page);
    if (page.length < PAGE_SIZE) return items;
  }
}

/** Returns a temporary link to the file, which must be opened within about three hours. */
export async function fileLink(env: TorboxEnv, source: Source, itemId: string, fileId: string): Promise<string> {
  return requestLink(env, source, itemId, { file_id: fileId });
}

/** Returns a temporary link to a zip of everything in the item. */
export async function zipLink(env: TorboxEnv, source: Source, itemId: string): Promise<string> {
  return requestLink(env, source, itemId, { zip_link: "true" });
}

async function requestLink(
  env: TorboxEnv,
  source: Source,
  itemId: string,
  params: Record<string, string>,
): Promise<string> {
  const link = await call<string>(env, `${source}/requestdl`, {
    token: env.TORBOX_API_KEY ?? "",
    [ID_PARAM[source]]: itemId,
    ...params,
  });
  if (!link) throw new TorboxError("ITEM_NOT_FOUND");
  return link;
}
