import type { Album } from "./types";

/** What we know about an album beyond its file names, from a lookup or from someone's edit. */
export interface AlbumDetails {
  /** "none" records that a lookup found nothing, so it isn't repeated. */
  kind: "match" | "none" | "edit";
  title: string;
  artist: string | null;
  year: number | null;
  artUrl: string | null;
  /** Edited names that artwork hasn't been looked up for yet. */
  artPending: boolean;
  /** Corrected titles by track id. */
  trackTitles: Record<string, string>;
  /** Optional manual classification override so users can fix Music vs Audiobook. */
  mediaKind?: "music" | "audiobook";
}

/** Applies details to an album as built from its files. */
export function applyDetails(album: Album, details: AlbumDetails): Album {
  if (details.kind === "none") return { ...album, needsLookup: false };
  return {
    ...album,
    title: details.title,
    artist: details.artist,
    year: details.year ?? (details.kind === "edit" ? null : album.year),
    artUrls: details.artUrl ? [...album.artUrls, details.artUrl] : album.artUrls,
    tracks: album.tracks.map((track) => ({ ...track, title: details.trackTitles[track.id] ?? track.title })),
    needsLookup: details.artPending,
    edited: details.kind === "edit",
    kind: details.mediaKind ?? album.kind,
  };
}
