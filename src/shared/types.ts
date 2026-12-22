export type Source = "torrents" | "webdl";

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
  download: {
    url: string;
    /** TorBox zips a whole item, so albums saved together download together. */
    albums: number;
  };
  needsLookup: boolean;
  edited: boolean;
}

export interface Library {
  albums: Album[];
}
