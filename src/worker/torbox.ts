import type { CachedFile, Source } from "../shared/types";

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
  detail?: string | null;
  data: T | null;
}

interface CachedTorrentEntry {
  hash?: string;
  name?: string;
  size?: number;
  files?: Array<{ name?: string; short_name?: string; size?: number }> | null;
}

interface CreateDownloadData {
  torrent_id?: number;
  usenetdownload_id?: number;
  hash?: string;
}

export interface CreatedDownload {
  id: number | null;
  hash: string | null;
  detail: string;
}

const ID_PARAM: Record<Source, string> = {
  torrents: "torrent_id",
  webdl: "web_id",
  usenet: "usenet_id",
};
const PAGE_SIZE = 1000;

export class TorboxError extends Error {
  constructor(
    readonly code: string,
    detail?: string | null,
  ) {
    super(describe(code, detail));
  }
}

function describe(code: string, detail?: string | null): string {
  switch (code) {
    case "NO_KEY":
      return "Add your TorBox API key in Cloudflare as TORBOX_API_KEY.";
    case "NO_AUTH":
    case "BAD_TOKEN":
    case "AUTH_ERROR":
      return "TorBox didn't accept the API key. Check TORBOX_API_KEY in Cloudflare.";
    case "ITEM_NOT_FOUND":
      return "TorBox no longer has this file.";
    case "RATE_LIMIT_EXCEEDED":
      return detail || "TorBox rate limit reached. Try again in a minute.";
    default:
      return detail || "TorBox isn't responding properly. Try again in a minute.";
  }
}

interface CallOptions {
  method?: "GET" | "POST";
  params?: Record<string, string>;
  json?: unknown;
  form?: FormData;
}

// Errors only ever carry TorBox's code: request URLs can contain the API key.
async function callEnvelope<T>(env: TorboxEnv, path: string, options: CallOptions = {}): Promise<Envelope<T>> {
  if (!env.TORBOX_API_KEY) throw new TorboxError("NO_KEY");
  const url = new URL(`/v1/api/${path}`, env.TORBOX_API_URL ?? "https://api.torbox.app");
  for (const [key, value] of Object.entries(options.params ?? {})) url.searchParams.set(key, value);

  const headers: Record<string, string> = { Authorization: `Bearer ${env.TORBOX_API_KEY}` };
  let requestBody: BodyInit | undefined;
  if (options.json !== undefined) {
    headers["Content-Type"] = "application/json";
    requestBody = JSON.stringify(options.json);
  } else if (options.form !== undefined) {
    requestBody = options.form;
  }

  let body: Envelope<T>;
  try {
    const response = await fetch(url, {
      method: options.method ?? "GET",
      headers,
      body: requestBody,
      signal: AbortSignal.timeout(20_000),
    });
    body = await response.json();
  } catch {
    throw new TorboxError("UNREACHABLE");
  }
  if (!body?.success) throw new TorboxError(body?.error ?? "UNKNOWN_ERROR", body?.detail);
  return body;
}

async function call<T>(env: TorboxEnv, path: string, params: Record<string, string>): Promise<T | null> {
  return (await callEnvelope<T>(env, path, { params })).data;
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

/**
 * Batch-checks which torrent infohashes are instantly cached on TorBox,
 * returning a map of lowercase hash -> list of files inside the cached torrent.
 */
export async function checkCachedTorrents(
  env: TorboxEnv,
  hashes: string[],
): Promise<Map<string, CachedFile[]>> {
  const unique = [...new Set(hashes.map((h) => h.trim().toLowerCase()).filter(Boolean))];
  const cached = new Map<string, CachedFile[]>();
  if (unique.length === 0) return cached;

  const { data } = await callEnvelope<Record<string, CachedTorrentEntry> | CachedTorrentEntry[] | false>(
    env,
    "torrents/checkcached",
    {
      method: "POST",
      params: { format: "object", list_files: "true" },
      json: { hashes: unique },
    },
  );
  if (!data || typeof data !== "object") return cached;

  const entries: Array<[string, CachedTorrentEntry]> = Array.isArray(data)
    ? data.filter((entry): entry is CachedTorrentEntry & { hash: string } => Boolean(entry?.hash)).map((e) => [e.hash, e])
    : Object.entries(data);

  for (const [hash, entry] of entries) {
    if (!entry) continue;
    const files: CachedFile[] = (entry.files ?? []).map((f) => ({
      name: f.name ?? f.short_name ?? "",
      sizeBytes: typeof f.size === "number" ? f.size : 0,
    }));
    cached.set(hash.toLowerCase(), files);
  }
  return cached;
}

export async function createTorrent(
  env: TorboxEnv,
  input: { magnet: string; name?: string; onlyIfCached?: boolean },
): Promise<CreatedDownload> {
  const form = new FormData();
  form.set("magnet", input.magnet);
  if (input.name) form.set("name", input.name);
  if (input.onlyIfCached) form.set("add_only_if_cached", "true");

  const envelope = await callEnvelope<CreateDownloadData>(env, "torrents/createtorrent", {
    method: "POST",
    form,
  });
  return {
    id: envelope.data?.torrent_id ?? null,
    hash: envelope.data?.hash ?? null,
    detail: envelope.detail ?? "Torrent added to TorBox.",
  };
}

export async function createUsenetDownload(
  env: TorboxEnv,
  input: { link: string; name?: string; onlyIfCached?: boolean },
): Promise<CreatedDownload> {
  const form = new FormData();
  form.set("link", input.link);
  if (input.name) form.set("name", input.name);
  if (input.onlyIfCached) form.set("add_only_if_cached", "true");

  const envelope = await callEnvelope<CreateDownloadData>(env, "usenet/createusenetdownload", {
    method: "POST",
    form,
  });
  return {
    id: envelope.data?.usenetdownload_id ?? null,
    hash: envelope.data?.hash ?? null,
    detail: envelope.detail ?? "Usenet download added to TorBox.",
  };
}
