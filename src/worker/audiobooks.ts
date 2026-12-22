import type { CatalogBook, TorrentRelease } from "../shared/types";
import type { ApibayEnv } from "./apibay";
import { cleanSearchQuery, detectFormat, extractHash, type KnabenEnv } from "./knaben";

interface OpenLibraryDoc {
  key?: string;
  title?: string;
  author_name?: string[];
  first_publish_year?: number;
  cover_i?: number;
}

interface KnabenHit {
  title?: string;
  hash?: string | null;
  magnetUrl?: string | null;
  bytes?: number;
  seeders?: number;
  peers?: number;
  tracker?: string | null;
  id?: string;
}

interface ApibayItem {
  name?: string;
  info_hash?: string;
  leechers?: string;
  seeders?: string;
  size?: string;
}

/** Knaben categories: 1004000 (Audio > Audiobooks), 9000000 (Books). */
const KNABEN_AUDIOBOOK_CATS = [1004000, 9000000];
const ZERO_HASH = "0".repeat(40);

export async function searchOpenLibrary(query: string, limit = 16): Promise<CatalogBook[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const url = new URL("https://openlibrary.org/search.json");
  url.searchParams.set("q", trimmed);
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("fields", "key,title,author_name,first_publish_year,cover_i");

  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) return [];
  const payload = (await response.json()) as { docs?: OpenLibraryDoc[] };

  return (payload.docs ?? [])
    .filter((d): d is OpenLibraryDoc & { key: string; title: string } => Boolean(d.key && d.title))
    .map((d) => ({
      id: d.key.replace(/^\/works\//, ""),
      title: d.title,
      author: d.author_name?.[0] ?? null,
      year: typeof d.first_publish_year === "number" ? d.first_publish_year : null,
      artUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : null,
    }));
}

export async function searchAudiobookTorrents(
  env: KnabenEnv & ApibayEnv,
  query: string,
): Promise<TorrentRelease[]> {
  const cleaned = cleanSearchQuery(query);
  if (!cleaned) return [];

  const knabenUrl = env.KNABEN_API_URL ?? "https://api.knaben.org/v1";
  const apibayBase = env.APIBAY_API_URL ?? "https://apibay.org";

  const fetchKnaben = async (q: string, cats?: number[]): Promise<TorrentRelease[]> => {
    const res = await fetch(knabenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        query: q,
        ...(cats ? { categories: cats } : {}),
        order_by: "seeders",
        order_direction: "desc",
        size: 40,
        hide_unsafe: true,
      }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { hits?: KnabenHit[] };
    const out: TorrentRelease[] = [];
    for (const hit of data.hits ?? []) {
      const title = hit.title?.trim();
      if (!title) continue;
      const hash = extractHash(hit);
      const magnet = hit.magnetUrl || (hash ? `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(title)}` : null);
      if (!magnet) continue;
      out.push({
        id: hash ?? hit.id ?? magnet,
        title,
        hash,
        magnet,
        sizeBytes: typeof hit.bytes === "number" ? hit.bytes : 0,
        seeders: typeof hit.seeders === "number" ? hit.seeders : 0,
        peers: typeof hit.peers === "number" ? hit.peers : 0,
        tracker: hit.tracker ?? null,
        format: /\bm4b\b/i.test(title) ? "M4B" : detectFormat(title),
        cached: false,
        files: [],
      });
    }
    return out;
  };

  const fetchApibayAudiobooks = async (q: string): Promise<TorrentRelease[]> => {
    const url = new URL("/q.php", apibayBase);
    url.searchParams.set("q", q);
    url.searchParams.set("cat", "102"); // TPB category 102 = Audio Books
    const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return [];
    const items = (await res.json()) as ApibayItem[];
    if (!Array.isArray(items)) return [];
    const out: TorrentRelease[] = [];
    for (const item of items) {
      const hash = item.info_hash?.trim().toLowerCase() ?? "";
      const title = item.name?.trim() ?? "";
      if (!title || !/^[a-f0-9]{40}$/.test(hash) || hash === ZERO_HASH) continue;
      out.push({
        id: hash,
        title,
        hash,
        magnet: `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(title)}`,
        sizeBytes: Number(item.size) || 0,
        seeders: Number(item.seeders) || 0,
        peers: Number(item.leechers) || 0,
        tracker: "TPB",
        format: /\bm4b\b/i.test(title) ? "M4B" : detectFormat(title),
        cached: false,
        files: [],
      });
    }
    return out;
  };

  const settled = await Promise.allSettled([
    fetchKnaben(cleaned, KNABEN_AUDIOBOOK_CATS),
    fetchKnaben(`${cleaned} audiobook`),
    fetchApibayAudiobooks(cleaned),
  ]);

  const byKey = new Map<string, TorrentRelease>();
  for (const res of settled) {
    if (res.status !== "fulfilled") continue;
    for (const item of res.value) {
      const key = item.hash ?? item.id;
      const existing = byKey.get(key);
      if (!existing || item.seeders > existing.seeders) {
        byKey.set(key, item);
      }
    }
  }
  return [...byKey.values()];
}
