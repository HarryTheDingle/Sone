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
  artUrl: string | null;
  tracks: Track[];
  download: {
    url: string;
    /** TorBox zips a whole item, so albums saved together download together. */
    albums: number;
  };
}

export interface Library {
  albums: Album[];
}
