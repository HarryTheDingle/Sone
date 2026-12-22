import { expect, it } from "vitest";
import type { Album } from "../src/shared/types";
import { search } from "../src/web/search";

const album = (artist: string | null, title: string, songs: string[]) =>
  ({ id: title, artist, title, tracks: songs.map((song) => ({ id: song, title: song })) }) as Album;
const albums = [
  album("Björn Åke", "Winter Kitchen", ["Kettle", "Winter Sun"]),
  album("The Lanterns", "Harbour Lights", ["Low Tide"]),
  album(null, "Old Tapes", ["Kettle Drum"]),
];

it("matches every word across names, ignoring case and accents", () => {
  const found = search(albums, "bjorn WINTER");
  expect(found.artists).toEqual([]);
  expect(found.albums.map((a) => a.title)).toEqual(["Winter Kitchen"]);
  expect(found.songs.map((s) => s.track.title)).toEqual(["Winter Sun"]);
});

it("lists songs only when their own title matches, and copes with no artist", () => {
  expect(search(albums, "lanterns").songs).toEqual([]);
  expect(search(albums, "lanterns").artists).toEqual(["The Lanterns"]);
  expect(search(albums, "kettle").songs.map((s) => s.track.title)).toEqual(["Kettle", "Kettle Drum"]);
  expect(search(albums, "null").albums).toEqual([]);
  expect(search(albums, "null").songs).toEqual([]);
});
