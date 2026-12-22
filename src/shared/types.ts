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
}

export interface Library {
  albums: Album[];
}
