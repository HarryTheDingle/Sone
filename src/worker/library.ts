import type { Album, AlbumVersion, SavedEasynewsTrack, Source, Track } from "../shared/types";
import type { TorboxFile, TorboxItem } from "./torbox";

const PLAYABLE = new Set(["mp3", "flac", "m4a", "m4b", "aac", "ogg", "opus", "wav"]);
const UNPLAYABLE = new Set(["wma", "ape", "wv", "aiff", "aif", "dsf", "dff"]);
const AUDIOBOOK_RE =
  /\b(?:audiobook|audio\s*book|unabridged|abridged|narrated\s+by|read\s+by|audible|blackstone\s+audio|tantor|podium\s+audio|brilliance\s+audio|recorded\s+books|penguin\s+audio|harper\s*audio)\b/i;
const CHAPTER_TRACK_RE =
  /\b(?:chapter|chap|ch\.?|part|pt\.?|prologue|epilogue|intro(?:duction)?|opening\s+credits|closing\s+credits)\s*\d*\b/i;
const QUALITY_RANK: Record<string, number> = {
  FLAC: 100,
  ALAC: 95,
  WAV: 90,
  M4B: 80,
  OPUS: 75,
  M4A: 70,
  AAC: 70,
  OGG: 65,
  MP3: 60,
};
const IMAGE = /\.(jpe?g|png|webp)$/i;
const EPUB = /\.epub$/i;
const COVER_NAME = /^(cover|folder|front|album|artwork)\b/i;
const DISC_FOLDER = /^(?:cd|dis[ck])[\s._-]*(\d{1,2})\b/i;
const DISC_AND_TRACK = /^(\d)-(\d{2})[\s._-]+(?=\S)/;
const NUMBER_THEN_MARK = /^(\d{1,3})(?:\s*[.)_]\s*|\s+-\s+|-(?=\D))(?=\S)/;
const NUMBER_THEN_SPACE = /^(\d{1,3})\s+(?=\S)/;

const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

interface Entry {
  file: TorboxFile;
  base: string;
  ext: string;
  disc: number | null;
}

interface Folder {
  path: string[];
  audio: Entry[];
  images: TorboxFile[];
  epubs: TorboxFile[];
}

export interface LibraryEpub {
  name: string;
  url: string;
}

/** Turns TorBox items into albums, one for each folder that holds audio. */
export function buildAlbums(source: Source, items: TorboxItem[]): Album[] {
  return items
    .filter((item) => item.download_finished && item.download_present)
    .flatMap((item) => {
      const allFolders = [...foldersOf(item)];
      const itemEpub = allFolders.flatMap(([, f]) => f.epubs)[0] ?? null;
      const folders = allFolders.filter(([, folder]) => folder.audio.length > 0);
      return folders.map(([key, folder]) => toAlbum(source, item, key, folder, folders.length, itemEpub));
    });
}

/** Collects all EPUB files across finished TorBox items so standalone EPUBs can link to audiobooks. */
export function collectEpubs(source: Source, items: TorboxItem[]): LibraryEpub[] {
  const out: LibraryEpub[] = [];
  for (const item of items) {
    if (!item.download_finished || !item.download_present) continue;
    for (const file of item.files ?? []) {
      const fileName = file.name.split("/").at(-1) ?? file.name;
      if (!EPUB.test(fileName)) continue;
      out.push({
        name: `${item.name} ${fileName}`,
        url: `/api/files/${source}/${item.id}/${file.id}`,
      });
    }
  }
  return out;
}

/** Matches standalone EPUBs in TorBox to audiobooks that don't already have a bundled EPUB. */
export function linkEpubsToAudiobooks(albums: Album[], epubs: LibraryEpub[]): Album[] {
  if (epubs.length === 0) return albums;
  const indexed = epubs.map((epub) => ({ epub, key: normalizeKey(epub.name), words: titleWords(epub.name) }));
  return albums.map((album) => {
    if (album.kind !== "audiobook" || album.epubUrl) return album;
    const bookKey = normalizeKey(album.title);
    const bookWords = [...titleWords(album.title)];
    if (bookWords.length === 0) return album;
    const match = indexed.find(({ key, words }) => {
      if (bookKey.length >= 5 && key.includes(bookKey)) return true;
      const hits = bookWords.filter((w) => words.has(w)).length;
      return bookWords.length >= 2 ? hits >= bookWords.length : hits === 1 && bookWords[0]!.length >= 5;
    });
    return match ? { ...album, epubUrl: match.epub.url } : album;
  });
}

function titleWords(text: string): Set<string> {
  const stop = new Set(["the", "and", "for", "with", "from", "epub", "audiobook", "book", "unabridged", "abridged"]);
  const words = text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stop.has(w));
  return new Set(words);
}

/** Groups saved Easynews tracks by artist + album into playable Album objects. */
export function buildEasynewsAlbums(tracks: SavedEasynewsTrack[]): Album[] {
  const groups = new Map<string, SavedEasynewsTrack[]>();
  for (const track of tracks) {
    const key = `${(track.artist ?? "").trim().toLowerCase()}::${track.album.trim().toLowerCase()}`;
    const list = groups.get(key) ?? [];
    list.push(track);
    groups.set(key, list);
  }

  return [...groups.entries()].map(([key, list]) => {
    const first = list[0]!;
    const artUrls = [...new Set(list.map((t) => t.artUrl).filter((u): u is string => Boolean(u)))];
    return {
      id: `easynews-${hashKey(key)}`,
      title: first.album,
      artist: first.artist,
      year: first.year,
      artUrls,
      tracks: list.map(
        (t, idx): Track => ({
          id: `easynews-${t.id}`,
          title: t.title,
          disc: 1,
          number: idx + 1,
          format: t.format.toUpperCase(),
          playable: PLAYABLE.has(t.format.toLowerCase()),
          url: `/api/easynews/tracks/${encodeURIComponent(t.id)}`,
        }),
      ),
      download: { url: `/api/easynews/tracks/${encodeURIComponent(first.id)}`, albums: 1 },
      needsLookup: artUrls.length === 0,
      edited: false,
    };
  });
}

/**
 * Collates duplicate format versions of the same album (e.g. FLAC + MP3),
 * picking the highest-quality version as primary and attaching alternates in `versions`.
 */
export function collateAlbums(albums: Album[]): Album[] {
  const groups = new Map<string, Album[]>();
  for (const album of albums) {
    const key = `${normalizeKey(album.artist)}::${normalizeKey(album.title)}`;
    const list = groups.get(key) ?? [];
    list.push(album);
    groups.set(key, list);
  }

  return [...groups.values()].map((group) => {
    if (group.length === 1) return group[0]!;
    const ranked = [...group].sort((a, b) => albumQualityScore(b) - albumQualityScore(a));
    const primary = ranked[0]!;
    const artUrls = [...new Set(ranked.flatMap((a) => a.artUrls))];
    const epubUrl = ranked.find((a) => a.epubUrl)?.epubUrl ?? null;
    const versions: AlbumVersion[] = ranked.map((a) => ({
      id: a.id,
      format: primaryFormatOf(a),
      tracks: a.tracks,
      download: a.download,
    }));
    return { ...primary, artUrls, versions, ...(epubUrl ? { epubUrl } : {}) };
  });
}

function albumQualityScore(album: Album): number {
  const playable = album.tracks.filter((t) => t.playable);
  if (playable.length === 0) return 0;
  const bestFormat = Math.max(...playable.map((t) => QUALITY_RANK[t.format.toUpperCase()] ?? 20));
  const fullAlbumBonus = !album.id.startsWith("easynews-") ? 1_000_000 : 0;
  return fullAlbumBonus + bestFormat * 1000 + playable.length;
}

function primaryFormatOf(album: Album): string {
  const counts = new Map<string, number>();
  for (const t of album.tracks) {
    const fmt = t.format.toUpperCase();
    counts.set(fmt, (counts.get(fmt) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "AUDIO";
}

function normalizeKey(text: string | null): string {
  return (text ?? "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function hashKey(text: string): string {
  let value = 2166136261;
  for (const char of text) value = Math.imul(value ^ char.codePointAt(0)!, 16777619);
  return (value >>> 0).toString(36);
}

export function sortAlbums(albums: Album[]): Album[] {
  return albums.sort(
    (a, b) =>
      byName.compare(a.artist ?? a.title, b.artist ?? b.title) ||
      (a.year ?? 0) - (b.year ?? 0) ||
      byName.compare(a.title, b.title),
  );
}

function foldersOf(item: TorboxItem): Map<string, Folder> {
  const folders = new Map<string, Folder>();
  for (const file of item.files ?? []) {
    const path = file.name.split("/").filter(Boolean);
    const fileName = path.pop() ?? file.name;
    const discFolder = path.at(-1)?.match(DISC_FOLDER);
    if (discFolder) path.pop();

    const key = path.join("/");
    let folder = folders.get(key);
    if (!folder) folders.set(key, (folder = { path, audio: [], images: [], epubs: [] }));

    const dot = fileName.lastIndexOf(".");
    const ext = fileName.slice(dot + 1).toLowerCase();
    if (dot > 0 && (PLAYABLE.has(ext) || UNPLAYABLE.has(ext))) {
      const disc = discFolder ? Number(discFolder[1]) : null;
      folder.audio.push({ file, base: fileName.slice(0, dot), ext, disc });
    } else if (IMAGE.test(fileName)) {
      folder.images.push(file);
    } else if (EPUB.test(fileName)) {
      folder.epubs.push(file);
    }
  }
  return folders;
}

function toAlbum(
  source: Source,
  item: TorboxItem,
  key: string,
  folder: Folder,
  siblings: number,
  fallbackEpub: TorboxFile | null = null,
): Album {
  const names = folder.path.length > 0 ? folder.path : [item.name.replace(/\.[a-z0-9]{2,4}$/i, "")];
  const info = parseAlbumName(names.at(-1)!, names.at(-2));
  const url = (file: TorboxFile) => `/api/files/${source}/${item.id}/${file.id}`;

  // "99 Problems" keeps its number unless every track in the folder starts with one.
  const allNumbered = folder.audio.length > 1 && folder.audio.every(({ base }) => /^\d/.test(base));
  const tracks = folder.audio.map(
    ({ file, base, ext, disc }): Track => ({
      id: `${source}-${item.id}-${file.id}`,
      ...parseTrackName(base, info.artist, allNumbered, disc),
      format: ext.toUpperCase(),
      playable: PLAYABLE.has(ext),
      url: url(file),
    }),
  );
  tracks.sort(
    (a, b) =>
      a.disc - b.disc ||
      (a.number ?? Infinity) - (b.number ?? Infinity) ||
      byName.compare(a.title, b.title),
  );

  const cover = folder.images.find((file) => COVER_NAME.test(file.name.split("/").at(-1)!)) ?? folder.images[0];
  const epub = folder.epubs[0] ?? fallbackEpub;
  const chapterMatches = folder.audio.filter((entry) => CHAPTER_TRACK_RE.test(entry.base)).length;
  const looksLikeChapters = folder.audio.length >= 3 && chapterMatches >= Math.ceil(folder.audio.length * 0.5);
  // Split MP3 audiobooks often name every file "<Book Title> 01.mp3", "<Book Title> 02.mp3", etc.
  const normAlbumTitle = normalizeKey(info.title);
  const repeatedTitleTracks =
    folder.audio.length >= 6 &&
    normAlbumTitle.length >= 4 &&
    folder.audio.filter((entry) => normalizeKey(entry.base).includes(normAlbumTitle)).length >=
      Math.ceil(folder.audio.length * 0.6);
  const isAudiobook =
    folder.audio.some((entry) => entry.ext === "m4b") ||
    AUDIOBOOK_RE.test(item.name) ||
    AUDIOBOOK_RE.test(key) ||
    looksLikeChapters ||
    repeatedTitleTracks;
  return {
    id: `${source}-${item.id}-${key}`,
    ...info,
    artUrls: cover ? [url(cover)] : [],
    tracks,
    download: { url: `/api/downloads/${source}/${item.id}`, albums: siblings },
    needsLookup: isAudiobook ? true : info.artist !== null,
    edited: false,
    kind: isAudiobook ? "audiobook" : "music",
    ...(epub ? { epubUrl: url(epub) } : {}),
  };
}

export function parseAlbumName(
  raw: string,
  parent?: string,
): { title: string; artist: string | null; year: number | null } {
  const spaced = raw.includes(" ") ? raw : raw.replaceAll("_", " ");
  const year = spaced.match(/[([]((?:19|20)\d{2})[^)\]]*[)\]]/) ?? spaced.match(/(?:^|- )((?:19|20)\d{2})(?= - )/);
  const parts = clean(spaced)
    .split(/\s+[-–]\s+/)
    .filter((part, i, all) => part && !(all.length > 1 && /^(19|20)\d{2}$/.test(part)));

  let artist: string | null = null;
  if (parts.length > 1) artist = parts.shift()!;
  else if (parent) artist = clean(parent).replace(/\s*[-–]?\s*discography$/i, "") || null;

  return { title: parts.join(" - ") || raw, artist, year: year ? Number(year[1]) : null };
}

/** Drops bracketed years and format notes such as [FLAC] or (320kbps). */
function clean(name: string): string {
  return name
    .replace(/\[[^\]]*\]|\{[^}]*\}/g, " ")
    .replace(/\((?:(?:19|20)\d{2}\b|[^)]*(?:flac|mp3|kbps|\d{2}-?bit|web|vinyl rip))[^)]*\)/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s-]+|[\s-]+$/g, "");
}

export function parseTrackName(
  base: string,
  artist: string | null,
  allNumbered: boolean,
  folderDisc: number | null,
): Pick<Track, "title" | "disc" | "number"> {
  let title = (base.includes(" ") ? base : base.replaceAll("_", " ")).trim();
  let disc = folderDisc ?? 1;
  let number: number | null = null;

  const discAndTrack = title.match(DISC_AND_TRACK);
  const spaced = title.match(NUMBER_THEN_SPACE);
  const numbered =
    title.match(NUMBER_THEN_MARK) ?? (spaced && (allNumbered || spaced[1]!.startsWith("0")) ? spaced : null);
  if (discAndTrack) {
    disc = folderDisc ?? Number(discAndTrack[1]);
    number = Number(discAndTrack[2]);
    title = title.slice(discAndTrack[0].length);
  } else if (numbered) {
    number = Number(numbered[1]);
    title = title.slice(numbered[0].length);
  }

  if (artist && title.toLowerCase().startsWith(`${artist.toLowerCase()} - `)) {
    title = title.slice(artist.length + 3).trim();
  }
  return { title, disc, number };
}
