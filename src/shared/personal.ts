import type { CatalogAlbum } from "./types";

export interface Playlist {
  id: string;
  name: string;
  /** May include songs that have since left TorBox. */
  trackIds: string[];
}

export interface BookProgress {
  albumId: string;
  trackId: string;
  time: number;
  duration: number;
  updatedAt: number;
}

/** What each person keeps for themselves. */
export interface Personal {
  favourites: string[];
  playlists: Playlist[];
  /** Albums they'd like to have. */
  wishlist: CatalogAlbum[];
  /** Saved playback position per audiobook album ID. */
  bookProgress?: Record<string, BookProgress>;
}

export interface Stats {
  seconds: number;
  plays: number;
  /** Most played first. */
  tracks: { id: string; plays: number }[];
}
