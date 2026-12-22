import { expect, it } from "vitest";
import type { Album } from "../src/shared/types";
import { listeningTime, rank } from "../src/web/stats";
import { moveItem, shuffled } from "../src/web/useQueue";

it("adds plays up by album and artist, leaving out songs that have gone", () => {
  const one = { id: "1", title: "One", artist: "A" } as Album;
  const two = { id: "2", title: "Two", artist: "A" } as Album;
  const three = { id: "3", title: "Three", artist: null } as Album;
  const song = (album: Album, id: string) => [id, { album, track: { id } }] as const;
  const songs = new Map([song(one, "a"), song(two, "b"), song(two, "c"), song(three, "d")]) as never;
  const plays = [["a", 5], ["gone", 4], ["b", 3], ["c", 3], ["d", 1]] as const;
  const top = rank({ seconds: 0, plays: 16, tracks: plays.map(([id, n]) => ({ id, plays: n })) }, songs);
  expect(top.songs.map((s) => s.item.track.id)).toEqual(["a", "b", "c", "d"]);
  expect(top.albums.map((a) => [a.item.title, a.plays])).toEqual([["Two", 6], ["One", 5], ["Three", 1]]);
  expect(top.artists).toEqual([{ item: "A", plays: 11 }]);
});

it("describes listening time", () => {
  expect([20, 60, 3540, 3600, 36_000_000].map(listeningTime)).toEqual([
    "less than a minute", "1 minute", "59 minutes", "1 hour", "10,000 hours",
  ]);
});

it("moves items by one place, stopping at the ends", () => {
  expect(moveItem([1, 2, 3], 1, -1)).toEqual([2, 1, 3]);
  expect(moveItem([1, 2, 3], 2, 1)).toEqual([1, 2, 3]);
  expect(moveItem([1, 2, 3], -1, 1)).toEqual([1, 2, 3]);
});

it("shuffles without losing songs", () => {
  expect(shuffled([1, 2, 3, 4, 5]).sort()).toEqual([1, 2, 3, 4, 5]);
});
