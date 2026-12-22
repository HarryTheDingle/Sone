import type { TorrentRelease } from "../shared/types";

export interface KnabenEnv {
  /** Overridden by the demo server or tests. */
  KNABEN_API_URL?: string;
}

interface KnabenHit {
  title?: string;
  hash?: string | null;
  magnetUrl?: string | null;
  link?: string | null;
  bytes?: number;
  seeders?: number;
  peers?: number;
  tracker?: string | null;
  id?: string;
}

interface KnabenResponse {
  hits?: KnabenHit[];
}

const BTIH_RE = /xt=urn:btih:([a-f0-9]{40}|[a-z2-7]{32})/i;
const FORMAT_RE = /\b(FLAC|ALAC|WAV|MP3|AAC|OPUS|OGG|DSD|APE|M4A)\b/i;

/** Audio parent + subcategories on Knaben (MP3, Lossless/FLAC, etc.). */
const AUDIO_CATEGORIES = [1000000, 1001000, 1002000, 1003000, 1004000, 1005000];

/**
 * Strips edition/remaster/featuring suffixes and punctuation that cause
 * torrent trackers and Usenet search to return zero hits.
 */
export function cleanSearchQuery(raw: string): string {
  return raw
    .replace(/\((?:[^)]*(?:remaster|deluxe|edition|version|expanded|anniversary|explicit|clean|bonus|feat\.?|ft\.?|live|mono|stereo)[^)]*)\)/gi, " ")
    .replace(/\[(?:[^\]]*(?:remaster|deluxe|edition|version|expanded|anniversary|explicit|clean|bonus|feat\.?|ft\.?)[^\]]*)\]/gi, " ")
    .replace(/\b(?:feat\.?|ft\.?)\s+[^-–(]+/gi, " ")
    .replace(/[:"'?!&/\\()[\]]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractHash(hit: { hash?: string | null; magnetUrl?: string | null }): string | null {
  if (hit.hash && /^[a-f0-9]{40}$/i.test(hit.hash.trim())) {
    return hit.hash.trim().toLowerCase();
  }
  const match = hit.magnetUrl?.match(BTIH_RE);
  return match ? match[1]!.toLowerCase() : null;
}

export function detectFormat(title: string): string | null {
  const match = title.match(FORMAT_RE);
  return match ? match[1]!.toUpperCase() : null;
}

export async function searchKnaben(env: KnabenEnv, query: string, limit = 50): Promise<TorrentRelease[]> {
  const trimmed = cleanSearchQuery(query);
  if (!trimmed) return [];

  const endpoint = env.KNABEN_API_URL ?? "https://api.knaben.org/v1";
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      query: trimmed,
      categories: AUDIO_CATEGORIES,
      order_by: "seeders",
      order_direction: "desc",
      size: limit,
      hide_unsafe: true,
    }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    throw new Error(`Knaben search failed (${response.status})`);
  }

  const payload = (await response.json()) as KnabenResponse;
  const seen = new Set<string>();
  const results: TorrentRelease[] = [];

  for (const hit of payload.hits ?? []) {
    const title = hit.title?.trim();
    if (!title) continue;

    const hash = extractHash(hit);
    const magnet =
      hit.magnetUrl ||
      (hash ? `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(title)}` : null);
    if (!magnet) continue;

    const id = hash ?? hit.id ?? magnet;
    if (seen.has(id)) continue;
    seen.add(id);

    results.push({
      id,
      title,
      hash,
      magnet,
      sizeBytes: typeof hit.bytes === "number" ? hit.bytes : 0,
      seeders: typeof hit.seeders === "number" ? hit.seeders : 0,
      peers: typeof hit.peers === "number" ? hit.peers : 0,
      tracker: hit.tracker ?? null,
      format: detectFormat(title),
      cached: false,
      files: [],
    });
  }

  return results;
}
