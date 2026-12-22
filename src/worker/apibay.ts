import type { TorrentRelease } from "../shared/types";
import { detectFormat } from "./knaben";

export interface ApibayEnv {
  /** Overridden in tests if needed. */
  APIBAY_API_URL?: string;
}

interface ApibayItem {
  id?: string;
  name?: string;
  info_hash?: string;
  leechers?: string;
  seeders?: string;
  size?: string;
  category?: string;
}

const ZERO_HASH = "0".repeat(40);

/**
 * Searches The Pirate Bay's public JSON API (APIBay) in the Audio category (cat=100: MP3, FLAC, Lossless, etc.).
 * Returns TorrentRelease candidates ready for TorBox checkcached.
 */
export async function searchApibay(env: ApibayEnv, query: string, limit = 40): Promise<TorrentRelease[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const base = env.APIBAY_API_URL ?? "https://apibay.org";
  const url = new URL("/q.php", base);
  url.searchParams.set("q", trimmed);
  url.searchParams.set("cat", "100");

  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    throw new Error(`APIBay search failed (${response.status})`);
  }

  const items = (await response.json()) as ApibayItem[];
  if (!Array.isArray(items)) return [];

  const results: TorrentRelease[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    const hash = item.info_hash?.trim().toLowerCase() ?? "";
    const title = item.name?.trim() ?? "";
    if (!title || !/^[a-f0-9]{40}$/.test(hash) || hash === ZERO_HASH) continue;
    if (seen.has(hash)) continue;
    seen.add(hash);

    results.push({
      id: hash,
      title,
      hash,
      magnet: `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(title)}`,
      sizeBytes: Number(item.size) || 0,
      seeders: Number(item.seeders) || 0,
      peers: Number(item.leechers) || 0,
      tracker: "TPB",
      format: detectFormat(title),
      cached: false,
      files: [],
    });
    if (results.length >= limit) break;
  }

  return results;
}
