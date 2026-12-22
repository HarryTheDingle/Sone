import type { Album, Track } from "./types";

export interface MediaArtworkItem {
  src: string;
}

export interface TrackMediaInfo {
  title: string;
  artist: string;
  album: string;
  artwork: MediaArtworkItem[];
}

/** Builds MediaMetadata-compatible info for Bluetooth car displays, lock screens, and OS media controls. */
export function buildMediaMetadata(album: Album, track: Track, baseHref: string): TrackMediaInfo {
  const artwork: MediaArtworkItem[] = [];
  for (const src of album.artUrls) {
    try {
      artwork.push({ src: new URL(src, baseHref).href });
    } catch {
      // Skip malformed URLs.
    }
  }
  return {
    title: track.title,
    artist: album.artist ?? "",
    album: album.title,
    artwork,
  };
}
