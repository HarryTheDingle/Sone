export interface Playlist {
  id: string;
  name: string;
  /** May include songs that have since left TorBox. */
  trackIds: string[];
}

/** What each person keeps for themselves. */
export interface Personal {
  favourites: string[];
  playlists: Playlist[];
}

export interface Stats {
  seconds: number;
  plays: number;
  /** Most played first. */
  tracks: { id: string; plays: number }[];
}
