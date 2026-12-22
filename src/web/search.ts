import type { Album, Track } from "../shared/types";

const MAX_SONGS = 50;

export interface Results {
  artists: string[];
  albums: Album[];
  songs: { album: Album; track: Track }[];
}

/** Finds albums, artists and songs containing every word, ignoring case and accents. */
export function search(albums: Album[], query: string): Results {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const hasAll = (text: string) => words.every((word) => text.includes(word));
  const songs = albums.flatMap((album) =>
    album.tracks
      .filter((track) => {
        const title = fold(track.title);
        return words.some((word) => title.includes(word)) && hasAll(`${title} ${fold(`${album.artist ?? ""} ${album.title}`)}`);
      })
      .map((track) => ({ album, track })),
  );
  return {
    artists: artistsOf(albums).filter((artist) => hasAll(fold(artist))),
    albums: albums.filter((album) => hasAll(fold(`${album.artist ?? ""} ${album.title}`))),
    songs: songs.slice(0, MAX_SONGS),
  };
}

export function artistsOf(albums: Album[]): string[] {
  const names = new Set(albums.flatMap((album) => album.artist ?? []));
  return [...names].sort(new Intl.Collator("en", { sensitivity: "base" }).compare);
}

function fold(text: string): string {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}
