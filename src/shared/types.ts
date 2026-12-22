export type Source = "torrents" | "webdl" | "usenet";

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

export interface Album {
  id: string;
  title: string;
  artist: string | null;
  year: number | null;
  /** Best first. Any of them may fail to load. */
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
  needsLookup: boolean;
  edited: boolean;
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

export interface DiscoverSearchResult {
  query: string;
  albums: CatalogAlbum[];
  artists: CatalogArtist[];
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
}

export interface EasynewsRelease {
  id: string;
  title: string;
  filename: string;
  format: string;
  sizeBytes: number;
  duration: string | null;
  streamUrl: string;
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
