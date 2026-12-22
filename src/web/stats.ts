import type { Stats } from "../shared/personal";
import type { Album } from "../shared/types";
import type { Song } from "./useQueue";

export interface Ranked<T> {
  item: T;
  plays: number;
}

export interface Favourites {
  songs: Ranked<Song>[];
  albums: Ranked<Album>[];
  artists: Ranked<string>[];
}

/** Adds plays up by song, album and artist, most played first. Songs no longer in TorBox are left out. */
export function rank(stats: Stats, songs: Map<string, Song>): Favourites {
  const played = stats.tracks.flatMap(({ id, plays }) => {
    const song = songs.get(id);
    return song ? [{ item: song, plays }] : [];
  });
  return {
    songs: played,
    albums: total(played.map(({ item, plays }) => ({ item: item.album, plays }))),
    artists: total(played.flatMap(({ item, plays }) => (item.album.artist ? [{ item: item.album.artist, plays }] : []))),
  };
}

function total<T>(entries: Ranked<T>[]): Ranked<T>[] {
  const totals = new Map<T, number>();
  for (const { item, plays } of entries) totals.set(item, (totals.get(item) ?? 0) + plays);
  return [...totals].map(([item, plays]) => ({ item, plays })).sort((a, b) => b.plays - a.plays);
}

export function listeningTime(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes === 0) return "less than a minute";
  if (minutes < 60) return minutes === 1 ? "1 minute" : `${minutes} minutes`;
  const hours = Math.round(minutes / 60);
  return hours === 1 ? "1 hour" : `${hours.toLocaleString("en-GB")} hours`;
}
