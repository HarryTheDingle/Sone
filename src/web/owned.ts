import type { Album } from "../shared/types";

export type OwnedAlbums = Map<string, Album>;

export function ownedLookup(albums: Album[]): OwnedAlbums {
  const map = new Map<string, Album>();
  for (const album of albums) {
    map.set(albumKey(album.artist, album.title), album);
  }
  return map;
}

export function ownedAlbum(owned: OwnedAlbums, album: { artist: string | null; title: string }): Album | undefined {
  return owned.get(albumKey(album.artist, album.title));
}

export function albumKey(artist: string | null, title: string): string {
  const clean = (s: string | null) =>
    (s ?? "")
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, "");
  return `${clean(artist)}::${clean(title)}`;
}
