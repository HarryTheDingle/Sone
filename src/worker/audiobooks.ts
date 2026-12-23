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

interface ItunesAudiobook {
  collectionName?: string;
  artistName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  releaseDate?: string;
}

function cleanBookQuery(raw: string): string {
  return raw
    .replace(/\((?:unabridged|abridged|audiobook|audio\s*book|mp3|m4b|read by[^)]*|narrated by[^)]*)\)/gi, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\b(?:unabridged|abridged|audiobook|audio\s*book|m4b|mp3|kbps|\d+k)\b/gi, " ")
    .replace(/[_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanItunesTitle(name: string): string {
  return name.replace(/\s*\((?:Unabridged|Abridged)\)\s*$/i, "").trim();
}

const SMALL_WORDS = new Set(["a", "an", "and", "book", "in", "of", "on", "the", "to"]);

function titleWords(title: string): Set<string> {
  const plain = title.normalize("NFKD").replace(/[\p{M}'’]/gu, "").toLowerCase();
  return new Set(plain.split(/[^\p{L}\p{N}]+/u).filter((word) => word && !SMALL_WORDS.has(word)));
}

/** The searches always answer with something, so check it's actually the book that was asked for. */
export function isSameBook(asked: string, found: string): boolean {
  const a = titleWords(cleanBookQuery(asked));
  const b = titleWords(cleanItunesTitle(found));
  if (a.size === 0 || b.size === 0) return false;
  const shared = [...a].filter((word) => b.has(word)).length;
  // Most of the asked title's meaningful words must appear in the match, and at least half of the match's words.
  return shared > 0 && shared >= Math.ceil(a.size * 0.6) && shared >= Math.ceil(b.size * 0.5);
}

function sameAuthor(asked: string | null, found: string | null | undefined): boolean {
  if (!asked || !found) return false;
  const a = titleWords(asked);
  const b = titleWords(found);
  if (a.size === 0 || b.size === 0) return false;
  return [...a].some((w) => b.has(w));
}

/**
 * Looks up clean title, author, year, and high-res cover art for an audiobook
 * using Apple's free iTunes Audiobooks API first, falling back to Open Library.
 */
export async function findAudiobook(
  title: string,
  artist: string | null,
): Promise<{ title: string; artist: string | null; year: number | null; artUrl: string | null } | null> {
  const cleanedTitle = cleanBookQuery(title);
  const cleanedArtist = artist ? cleanBookQuery(artist) : "";
  const term = [cleanedArtist, cleanedTitle].filter(Boolean).join(" ");
  if (!term) return null;

  // 1. iTunes Audiobooks API (free, no key, square 600x600 audiobook covers)
  try {
    const url = new URL("https://itunes.apple.com/search");
    url.searchParams.set("media", "audiobook");
    url.searchParams.set("entity", "audiobook");
    url.searchParams.set("limit", "10");
    url.searchParams.set("term", term);
    const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8_000) });
    if (res.ok) {
      const data = (await res.json()) as { results?: ItunesAudiobook[] };
      const matches = (data.results ?? []).filter((r) => r.collectionName && isSameBook(cleanedTitle, r.collectionName));
      const authorMatches = cleanedArtist ? matches.filter((r) => sameAuthor(cleanedArtist, r.artistName)) : matches;
      const pool = authorMatches.length > 0 ? authorMatches : cleanedArtist ? [] : matches;
      const best = pool.find((r) => r.artworkUrl100 || r.artworkUrl60) ?? pool[0];
      if (best?.collectionName) {
        const rawArt = best.artworkUrl100 ?? best.artworkUrl60 ?? null;
        const artUrl = rawArt ? rawArt.replace(/100x100bb|60x60bb/i, "600x600bb") : null;
        const yearMatch = best.releaseDate?.match(/^(\d{4})/);
        return {
          title: cleanItunesTitle(best.collectionName),
          artist: best.artistName?.trim() || artist,
          year: yearMatch ? Number(yearMatch[1]) : null,
          artUrl,
        };
      }
    }
  } catch {
    // Fall through to Open Library.
  }

  // 2. Fallback: Open Library
  try {
    const matches = (await searchOpenLibrary(term, 10)).filter((b) => isSameBook(cleanedTitle, b.title));
    const authorMatches = cleanedArtist ? matches.filter((b) => sameAuthor(cleanedArtist, b.author)) : matches;
    const pool = authorMatches.length > 0 ? authorMatches : cleanedArtist ? [] : matches;
    const best = pool.find((b) => b.artUrl) ?? pool[0];
    if (best) {
      return {
        title: best.title,
        artist: best.author ?? artist,
        year: best.year,
        artUrl: best.artUrl ? best.artUrl.replace(/-M\.jpg$/i, "-L.jpg") : null,
      };
    }
  } catch {
    // Ignore fallback errors.
  }

  return null;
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

const KNABEN_EBOOK_CATS = [9000000, 9001000];

export async function searchEpubTorrents(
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
        size: 30,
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
        format: /\bepub\b/i.test(title) ? "EPUB" : /\bpdf\b/i.test(title) ? "PDF" : "EBOOK",
        cached: false,
        files: [],
      });
    }
    return out;
  };

  const fetchApibayEbooks = async (q: string): Promise<TorrentRelease[]> => {
    const url = new URL("/q.php", apibayBase);
    url.searchParams.set("q", q);
    url.searchParams.set("cat", "601"); // TPB category 601 = E-books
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
        format: /\bepub\b/i.test(title) ? "EPUB" : /\bpdf\b/i.test(title) ? "PDF" : "EBOOK",
        cached: false,
        files: [],
      });
    }
    return out;
  };

  const settled = await Promise.allSettled([
    fetchKnaben(`${cleaned} epub`, KNABEN_EBOOK_CATS),
    fetchKnaben(`${cleaned} epub`),
    fetchApibayEbooks(`${cleaned} epub`),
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
