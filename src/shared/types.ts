export type Source = "torrents" | "webdl" | "usenet";

export interface Chapter {
  title: string;
  startTime: number;
}

export interface Track {
  id: string;
  title: string;
  disc: number;
  number: number | null;
  format: string;
  /** False for formats browsers can't decode, such as WMA and APE. */
  playable: boolean;
  url: string;
}

export interface AlbumVersion {
  id: string;
  format: string;
  tracks: Track[];
  download: Album["download"];
}

export interface Album {
  id: string;
  title: string;
  artist: string | null;
  year: number | null;
  /** Tried in order: saved artwork from MusicBrainz, then an image file beside the tracks. */
  artUrls: string[];
  tracks: Track[];
  /** Null for free music, which stays on the site it came from. */
  download: {
    url: string;
    /** TorBox zips a whole item, so albums saved together download together. */
    albums: number;
  } | null;
  /** Set for free music, with its page on the site it plays from. */
  free?: { site: FreeSite; page: string };
  /** True while the album still needs an online lookup for artwork and details. */
  needsLookup: boolean;
  /** True when someone has corrected the album's name or track titles by hand. */
  edited: boolean;
  /** Distinguishes audiobooks from music albums. */
  kind?: "music" | "audiobook";
  /** Alternate format copies (e.g. MP3 alongside FLAC) collated under this album. */
  versions?: AlbumVersion[];
  /** Optional linked EPUB file URL on TorBox (bundled or matched from the library). */
  epubUrl?: string | null;
}

export interface EpubChapter {
  id: string;
  title: string;
  paragraphs: string[];
  /** Cumulative word counts at the end of each paragraph (same length as paragraphs). */
  wordOffsets: number[];
  words: number;
}

export interface EpubBook {
  title: string;
  author: string | null;
  chapters: EpubChapter[];
  totalWords: number;
}

export interface CatalogBook {
  id: string;
  title: string;
  author: string | null;
  year: number | null;
  artUrl: string | null;
}

export interface UserProfile {
  email: string;
  name: string;
  initials: string;
}

export interface Library {
  albums: Album[];
}

export type FreeSite = "archive" | "jamendo";

export interface FreeAlbum {
  site: FreeSite;
  id: string;
  title: string;
  artist: string | null;
  year: number | null;
  detail: string | null;
  artUrl: string | null;
}

export interface FreeSearchResult {
  albums: FreeAlbum[];
  sites: { archive: "ok" | "error"; jamendo: "ok" | "unconfigured" | "error" };
}

export interface CatalogArtist {
  id: string;
  name: string;
  disambiguation: string | null;
  country: string | null;
  tags: string[];
}

export interface CatalogAlbum {
  id: string;
  title: string;
  artist: string | null;
  artistId: string | null;
  year: number | null;
  type: string | null;
  artUrl: string;
}

export interface CatalogTrack {
  id: string;
  number: number;
  disc: number;
  title: string;
  durationMs: number | null;
}

export interface CatalogAlbumDetail {
  album: CatalogAlbum;
  tracks: CatalogTrack[];
}

export interface CatalogTrackHit {
  id: string;
  title: string;
  artist: string;
  artistId: string | null;
  album: string;
  albumId: string | null;
  artUrl: string;
  durationMs: number | null;
}

export interface DiscoverSearchResult {
  query: string;
  albums: CatalogAlbum[];
  artists: CatalogArtist[];
  tracks?: CatalogTrackHit[];
}

export interface CatalogArtistDetail {
  artist: CatalogArtist;
  albums: CatalogAlbum[];
}

export interface CachedFile {
  name: string;
  sizeBytes: number;
}

export interface TorrentRelease {
  id: string;
  title: string;
  hash: string | null;
  magnet: string | null;
  sizeBytes: number;
  seeders: number;
  peers: number;
  tracker: string | null;
  format: string | null;
  cached: boolean;
  files: CachedFile[];
  /** True when TorBox's cached file list explicitly contains the searched track. */
  matchedTrack?: boolean;
}

export interface EasynewsRelease {
  id: string;
  title: string;
  filename: string;
  format: string;
  sizeBytes: number;
  duration: string | null;
  streamUrl: string;
  /** Encoded target token used to save this track to the Easynews library. */
  targetToken?: string;
}

export interface SavedEasynewsTrack {
  id: string;
  title: string;
  artist: string | null;
  album: string;
  year: number | null;
  artUrl: string | null;
  filename: string;
  format: string;
  sizeBytes: number;
  duration: string | null;
  directUrl: string;
  addedAt: number;
}

export interface SaveEasynewsRequest {
  id: string;
  title: string;
  artist?: string | null;
  album?: string;
  year?: number | null;
  artUrl?: string | null;
  filename: string;
  format: string;
  sizeBytes?: number;
  duration?: string | null;
  targetToken: string;
}

export interface ReleaseSearchResult {
  query: string;
  torrents: TorrentRelease[];
  easynews: EasynewsRelease[];
  sources: {
    knaben: "ok" | "error";
    easynews: "ok" | "unconfigured" | "error";
    torboxCache: "ok" | "skipped" | "error";
  };
}

export type AddDownloadRequest =
  | { type: "torrent"; magnet: string; name?: string; onlyIfCached?: boolean }
  | { type: "usenet"; link: string; name?: string; onlyIfCached?: boolean };

export interface AddDownloadResult {
  ok: true;
  source: "torrents" | "usenet";
  id: number | null;
  hash: string | null;
  detail: string;
}
