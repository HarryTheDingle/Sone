import type { EpubBook, EpubChapter } from "./types";

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
}

const UTF8 = new TextDecoder("utf-8", { fatal: false });

/**
 * Parses an EPUB binary (ArrayBuffer or Uint8Array) into structured chapters and paragraphs.
 * Works in Cloudflare Workers, modern browsers/WebViews (iOS 16.4+, Android Chrome), and Node 22+
 * with zero external dependencies.
 */
export async function parseEpub(input: ArrayBuffer | Uint8Array): Promise<EpubBook> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const entries = indexZip(bytes);

  const readText = async (path: string): Promise<string | null> => {
    const normalized = normalizeZipPath(path);
    const entry = entries.get(normalized) ?? entries.get(decodeSafe(normalized));
    if (!entry) return null;
    const raw = await extractEntry(bytes, entry);
    return UTF8.decode(raw);
  };

  // 1. Locate the OPF package file via META-INF/container.xml
  const containerXml = await readText("META-INF/container.xml");
  let opfPath = containerXml?.match(/full-path\s*=\s*["']([^"']+)["']/i)?.[1] ?? "";
  if (!opfPath) {
    for (const name of entries.keys()) {
      if (name.toLowerCase().endsWith(".opf")) {
        opfPath = name;
        break;
      }
    }
  }
  if (!opfPath) throw new Error("This file doesn't look like a valid EPUB (missing OPF package).");

  const opfXml = await readText(opfPath);
  if (!opfXml) throw new Error("Couldn't read the EPUB package file.");
  const opfDir = dirOf(opfPath);

  // 2. Metadata
  const title = cleanText(extractTagText(opfXml, "dc:title") ?? extractTagText(opfXml, "title") ?? "Untitled");
  const author = cleanText(extractTagText(opfXml, "dc:creator") ?? "") || null;

  // 3. Manifest items (id -> { href, mediaType, properties })
  const manifest = new Map<string, { href: string; mediaType: string; properties: string }>();
  for (const tag of opfXml.matchAll(/<item\b([^>]*)\/?>/gi)) {
    const attrs = parseAttrs(tag[1] ?? "");
    if (!attrs.id || !attrs.href) continue;
    manifest.set(attrs.id, {
      href: resolveZipPath(opfDir, decodeSafe(attrs.href)),
      mediaType: (attrs["media-type"] ?? "").toLowerCase(),
      properties: (attrs.properties ?? "").toLowerCase(),
    });
  }

  // 4. TOC labels (EPUB3 nav or EPUB2 NCX) mapped by normalized file path
  const tocTitles = new Map<string, string>();
  const navItem = [...manifest.values()].find((item) => item.properties.split(/\s+/).includes("nav"));
  if (navItem) {
    const navHtml = await readText(navItem.href);
    if (navHtml) parseNavToc(navHtml, dirOf(navItem.href), tocTitles);
  }
  if (tocTitles.size === 0) {
    const ncxItem = [...manifest.values()].find(
      (item) => item.mediaType.includes("dtbncx") || item.href.toLowerCase().endsWith(".ncx"),
    );
    if (ncxItem) {
      const ncxXml = await readText(ncxItem.href);
      if (ncxXml) parseNcxToc(ncxXml, dirOf(ncxItem.href), tocTitles);
    }
  }

  // 5. Spine reading order
  const spineIds: string[] = [];
  const spineMatch = opfXml.match(/<spine\b[^>]*>([\s\S]*?)<\/spine>/i);
  if (spineMatch) {
    for (const ref of spineMatch[1]!.matchAll(/<itemref\b([^>]*)\/?>/gi)) {
      const attrs = parseAttrs(ref[1] ?? "");
      if (attrs.idref && attrs.linear !== "no") spineIds.push(attrs.idref);
    }
  }

  const chapters: EpubChapter[] = [];
  let totalWords = 0;

  for (let i = 0; i < spineIds.length; i += 1) {
    const item = manifest.get(spineIds[i]!);
    if (!item) continue;
    if (item.mediaType && !item.mediaType.includes("html") && !item.mediaType.includes("xml")) continue;
    const html = await readText(item.href);
    if (!html) continue;

    const { heading, paragraphs } = extractParagraphs(html);
    if (paragraphs.length === 0) continue;

    const wordOffsets: number[] = [];
    let chapterWords = 0;
    for (const p of paragraphs) {
      chapterWords += countWords(p);
      wordOffsets.push(chapterWords);
    }
    if (chapterWords === 0) continue;

    const chapterTitle =
      tocTitles.get(item.href) ??
      heading ??
      `Section ${chapters.length + 1}`;

    chapters.push({
      id: `ch-${chapters.length + 1}`,
      title: chapterTitle,
      paragraphs,
      wordOffsets,
      words: chapterWords,
    });
    totalWords += chapterWords;
  }

  if (chapters.length === 0) {
    throw new Error("No readable text chapters were found in this EPUB.");
  }

  return { title, author, chapters, totalWords };
}

/** Reads the ZIP central directory and returns a map of normalized path -> entry metadata. */
function indexZip(bytes: Uint8Array): Map<string, ZipEntry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Locate End of Central Directory (EOCD) signature 0x06054b50
  const minEocd = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minEocd; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error("Couldn't read EPUB archive (not a valid ZIP file).");

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const map = new Map<string, ZipEntry>();

  let pos = cdOffset;
  for (let i = 0; i < entryCount && pos + 46 <= bytes.length; i += 1) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const method = view.getUint16(pos + 10, true);
    const compressedSize = view.getUint32(pos + 20, true);
    const uncompressedSize = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const name = normalizeZipPath(UTF8.decode(bytes.subarray(pos + 46, pos + 46 + nameLen)));
    map.set(name, { name, method, compressedSize, uncompressedSize, localOffset });
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return map;
}

async function extractEntry(bytes: Uint8Array, entry: ZipEntry): Promise<Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const off = entry.localOffset;
  if (off + 30 > bytes.length || view.getUint32(off, true) !== 0x04034b50) {
    throw new Error(`Corrupt ZIP entry: ${entry.name}`);
  }
  const nameLen = view.getUint16(off + 26, true);
  const extraLen = view.getUint16(off + 28, true);
  const dataStart = off + 30 + nameLen + extraLen;
  const slice = bytes.subarray(dataStart, dataStart + entry.compressedSize);

  if (entry.method === 0) return slice;
  if (entry.method === 8) return await inflateRaw(slice);
  throw new Error(`Unsupported EPUB compression method (${entry.method}).`);
}

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  void writer.write(copy).then(() => writer.close());
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function parseNavToc(html: string, baseDir: string, map: Map<string, string>) {
  const nav = html.match(/<nav\b[^>]*epub:type\s*=\s*["'][^"']*toc[^"']*["'][^>]*>([\s\S]*?)<\/nav>/i)?.[1] ?? html;
  for (const link of nav.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = (link[1] ?? "").split("#")[0] ?? "";
    const label = cleanText(stripTags(link[2] ?? ""));
    if (!href || !label) continue;
    const resolved = resolveZipPath(baseDir, decodeSafe(href));
    if (!map.has(resolved)) map.set(resolved, label);
  }
}

function parseNcxToc(xml: string, baseDir: string, map: Map<string, string>) {
  for (const point of xml.matchAll(/<navPoint\b[^>]*>([\s\S]*?)<\/navPoint>/gi)) {
    const block = point[1] ?? "";
    const label = cleanText(stripTags(block.match(/<text>([\s\S]*?)<\/text>/i)?.[1] ?? ""));
    const src = (block.match(/<content\b[^>]*src\s*=\s*["']([^"']+)["']/i)?.[1] ?? "").split("#")[0] ?? "";
    if (!src || !label) continue;
    const resolved = resolveZipPath(baseDir, decodeSafe(src));
    if (!map.has(resolved)) map.set(resolved, label);
  }
}

function extractParagraphs(html: string): { heading: string | null; paragraphs: string[] } {
  const body = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? html;
  const cleaned = body
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");

  const headingMatch = cleaned.match(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/i);
  const heading = headingMatch ? cleanText(stripTags(headingMatch[1] ?? "")) || null : null;

  const paragraphs: string[] = [];
  // Extract block-level text elements in document order
  const blockRe = /<(p|h[1-6]|blockquote|li)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  for (const match of cleaned.matchAll(blockRe)) {
    const text = cleanText(stripTags(match[2] ?? ""));
    if (text) paragraphs.push(text);
  }

  // Fallback for EPUBs that use <div> or <br> instead of <p>
  if (paragraphs.length === 0) {
    const parts = cleaned
      .replace(/<(?:br|hr)\b[^>]*\/?>/gi, "\n")
      .replace(/<\/(?:div|section|article)>/gi, "\n")
      .split(/\n+/);
    for (const part of parts) {
      const text = cleanText(stripTags(part));
      if (text) paragraphs.push(text);
    }
  }

  return { heading, paragraphs };
}

function extractTagText(xml: string, tag: string): string | null {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = xml.match(new RegExp(`<${escaped}\\b[^>]*>([\\s\\S]*?)<\\/${escaped}>`, "i"));
  return match ? stripTags(match[1] ?? "") : null;
}

function parseAttrs(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of raw.matchAll(/([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    out[m[1]!.toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? "");
  }
  return out;
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, " "));
}

function cleanText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&mdash;/gi, "—")
    .replace(/&ndash;/gi, "–")
    .replace(/&hellip;/gi, "…")
    .replace(/&lsquo;/gi, "‘")
    .replace(/&rsquo;/gi, "’")
    .replace(/&ldquo;/gi, "“")
    .replace(/&rdquo;/gi, "”")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)));
}

function dirOf(path: string): string {
  const idx = path.lastIndexOf("/");
  return idx >= 0 ? path.slice(0, idx + 1) : "";
}

function normalizeZipPath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\/+/, "");
}

function resolveZipPath(baseDir: string, relative: string): string {
  const parts = `${baseDir}${relative}`.replace(/\\/g, "/").split("/");
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out.join("/");
}

function decodeSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Maps a playback progress fraction (0..1) to a chapter and paragraph index in an EpubBook,
 * using cumulative word counts so speech pace stays proportional to text length.
 */
export function locateByProgress(book: EpubBook, fraction: number): { chapterIndex: number; paragraphIndex: number } {
  const clamped = Math.max(0, Math.min(1, fraction));
  const targetWord = clamped * book.totalWords;
  let seen = 0;
  for (let c = 0; c < book.chapters.length; c += 1) {
    const ch = book.chapters[c]!;
    if (seen + ch.words >= targetWord || c === book.chapters.length - 1) {
      const localWord = Math.max(0, targetWord - seen);
      let p = ch.wordOffsets.findIndex((w) => w >= localWord);
      if (p < 0) p = Math.max(0, ch.paragraphs.length - 1);
      return { chapterIndex: c, paragraphIndex: p };
    }
    seen += ch.words;
  }
  return { chapterIndex: 0, paragraphIndex: 0 };
}

/** Inverse of locateByProgress: returns the fraction (0..1) of the book at a given chapter + paragraph. */
export function progressOfLocation(book: EpubBook, chapterIndex: number, paragraphIndex: number): number {
  if (book.totalWords <= 0) return 0;
  let wordsBefore = 0;
  for (let c = 0; c < chapterIndex && c < book.chapters.length; c += 1) {
    wordsBefore += book.chapters[c]!.words;
  }
  const ch = book.chapters[chapterIndex];
  if (ch && paragraphIndex > 0) {
    wordsBefore += ch.wordOffsets[Math.min(paragraphIndex - 1, ch.wordOffsets.length - 1)] ?? 0;
  }
  return Math.max(0, Math.min(1, wordsBefore / book.totalWords));
}

function normalizeChapterLabel(text: string): string {
  return text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractChapterNumber(text: string): number | null {
  const m = text.match(/\b(?:chapter|chap|ch|part|pt|section|book)\s*(\d{1,3})\b/i) ?? text.match(/^(\d{1,3})\b/);
  return m ? Number(m[1]) : null;
}

/**
 * Matches an audio chapter title/index to the corresponding EPUB chapter when possible,
 * then locates the paragraph proportionally within that chapter.
 * Returns null if no confident chapter match is found (caller falls back to whole-book progress).
 */
export function locateByChapterProgress(
  book: EpubBook,
  audioChapterTitle: string | null,
  withinChapterFraction: number,
): { chapterIndex: number; paragraphIndex: number } | null {
  if (!audioChapterTitle || book.chapters.length === 0) return null;
  const normAudio = normalizeChapterLabel(audioChapterTitle);
  const audioNum = extractChapterNumber(audioChapterTitle);

  let matchedIndex = -1;
  if (normAudio.length >= 3) {
    matchedIndex = book.chapters.findIndex((ch) => {
      const normEpub = normalizeChapterLabel(ch.title);
      return normEpub === normAudio || (normEpub.length >= 4 && (normEpub.includes(normAudio) || normAudio.includes(normEpub)));
    });
  }
  if (matchedIndex < 0 && audioNum !== null) {
    matchedIndex = book.chapters.findIndex((ch) => extractChapterNumber(ch.title) === audioNum);
  }
  if (matchedIndex < 0) return null;

  const ch = book.chapters[matchedIndex]!;
  const targetWord = Math.max(0, Math.min(1, withinChapterFraction)) * ch.words;
  let p = ch.wordOffsets.findIndex((w) => w >= targetWord);
  if (p < 0) p = Math.max(0, ch.paragraphs.length - 1);
  return { chapterIndex: matchedIndex, paragraphIndex: p };
}

