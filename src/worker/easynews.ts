import type { EasynewsRelease } from "../shared/types";

export interface EasynewsEnv {
  EASYNEWS_USERNAME?: string;
  EASYNEWS_PASSWORD?: string;
  /** Overridden by the demo server or tests. */
  EASYNEWS_API_URL?: string;
}

interface EasynewsItem {
  hash?: string;
  /** Easynews also indexes fields numerically in some responses. */
  "0"?: string;
  "4"?: string;
  "10"?: string;
  "11"?: string;
  "14"?: string;
  filename?: string;
  ext?: string;
  size?: number | string;
  rawSize?: number;
  runtime?: string;
  sig?: string;
  subject?: string;
}

interface EasynewsSearchResponse {
  data?: EasynewsItem[];
  downURL?: string;
  dlFarm?: string;
  dlPort?: string | number;
  sid?: string;
}

const AUDIO_EXTENSIONS = new Set(["mp3", "flac", "m4a", "aac", "ogg", "opus", "wav"]);

export function isEasynewsConfigured(env: EasynewsEnv): boolean {
  return Boolean(env.EASYNEWS_USERNAME && env.EASYNEWS_PASSWORD);
}

function basicAuthHeader(env: EasynewsEnv): string {
  return `Basic ${btoa(`${env.EASYNEWS_USERNAME ?? ""}:${env.EASYNEWS_PASSWORD ?? ""}`)}`;
}

function encodeTarget(url: string): string {
  return btoa(url).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeTarget(token: string): string | null {
  try {
    const padded = token.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((token.length + 3) % 4);
    return atob(padded);
  } catch {
    return null;
  }
}

function isAllowedEasynewsUrl(raw: string, env: EasynewsEnv): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (env.EASYNEWS_API_URL) {
    try {
      const configured = new URL(env.EASYNEWS_API_URL);
      if (parsed.origin === configured.origin) return parsed;
    } catch {
      // Fall through to default host check.
    }
  }
  if (parsed.protocol !== "https:") return null;
  const host = parsed.hostname.toLowerCase();
  if (host === "easynews.com" || host.endsWith(".easynews.com")) return parsed;
  return null;
}

export async function searchEasynews(env: EasynewsEnv, query: string, limit = 30): Promise<EasynewsRelease[]> {
  if (!isEasynewsConfigured(env)) return [];
  const trimmed = query.trim();
  if (!trimmed) return [];

  const base = env.EASYNEWS_API_URL ?? "https://members.easynews.com";
  const url = new URL("/2.0/search/solr-search/", base);
  url.searchParams.set("fly", "2");
  url.searchParams.set("pno", "1");
  url.searchParams.set("pby", String(limit));
  url.searchParams.set("u", "1");
  url.searchParams.set("chm", "1");
  url.searchParams.set("s1", "dsize");
  url.searchParams.set("s1d", "-");
  url.searchParams.set("st", "adv");
  url.searchParams.set("safeO", "0");
  url.searchParams.set("sb", "1");
  url.searchParams.set("fex", [...AUDIO_EXTENSIONS].join(","));
  url.searchParams.set("gps", trimmed);

  const response = await fetch(url, {
    headers: {
      Authorization: basicAuthHeader(env),
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    throw new Error(`Easynews search failed (${response.status})`);
  }

  const payload = (await response.json()) as EasynewsSearchResponse;
  const downUrl = payload.downURL?.replace(/\/$/, "") ?? `${base.replace(/\/$/, "")}/dl`;
  const dlFarm = payload.dlFarm;
  const dlPort = payload.dlPort;
  const sid = payload.sid;

  const releases: EasynewsRelease[] = [];
  for (const item of payload.data ?? []) {
    const hash = item.hash ?? item["0"];
    const rawName = (item.filename ?? item["10"] ?? "").trim();
    const rawExt = (item.ext ?? item["11"] ?? "").replace(/^\./, "").toLowerCase();
    if (!hash || !rawName || !AUDIO_EXTENSIONS.has(rawExt)) continue;

    const fullFilename = rawName.toLowerCase().endsWith(`.${rawExt}`) ? rawName : `${rawName}.${rawExt}`;
    const farmPrefix = dlFarm ? `/${dlFarm}${dlPort ? `/${dlPort}` : ""}` : "";
    const sigParam = sid && item.sig ? `?sid=${encodeURIComponent(`${sid}:${item.sig}`)}` : "";
    const directUrl = `${downUrl}${farmPrefix}/${encodeURIComponent(hash)}.${rawExt}/${encodeURIComponent(fullFilename)}${sigParam}`;

    const sizeBytes =
      typeof item.rawSize === "number"
        ? item.rawSize
        : typeof item.size === "number"
          ? item.size
          : 0;

    releases.push({
      id: hash,
      title: (item.subject ?? rawName).trim(),
      filename: fullFilename,
      format: rawExt.toUpperCase(),
      sizeBytes,
      duration: item.runtime ?? item["14"] ?? null,
      streamUrl: `/api/easynews/stream?target=${encodeURIComponent(encodeTarget(directUrl))}`,
    });
  }

  return releases;
}

/**
 * Proxies an Easynews audio file with Range support so Easynews credentials
 * stay on the Worker and never reach the browser.
 */
export async function streamEasynews(env: EasynewsEnv, request: Request, targetToken: string): Promise<Response> {
  if (!isEasynewsConfigured(env)) {
    return Response.json({ error: "Easynews is not configured on this server." }, { status: 503 });
  }
  const decoded = decodeTarget(targetToken);
  const target = decoded ? isAllowedEasynewsUrl(decoded, env) : null;
  if (!target) {
    return Response.json({ error: "Invalid Easynews stream target." }, { status: 400 });
  }

  const headers: Record<string, string> = {
    Authorization: basicAuthHeader(env),
  };
  const range = request.headers.get("Range");
  if (range) headers["Range"] = range;

  const upstream = await fetch(target, { headers, redirect: "follow" });
  if (!upstream.ok && upstream.status !== 206) {
    return Response.json({ error: "Easynews stream failed." }, { status: 502 });
  }

  const outHeaders = new Headers();
  for (const name of ["Content-Type", "Content-Length", "Content-Range", "Accept-Ranges"]) {
    const value = upstream.headers.get(name);
    if (value) outHeaders.set(name, value);
  }
  outHeaders.set("Cache-Control", "private, no-store");
  return new Response(upstream.body, { status: upstream.status, headers: outHeaders });
}
