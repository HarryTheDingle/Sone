import { describe, expect, it } from "vitest";
import { buildAlbums, buildEasynewsAlbums, collateAlbums, parseAlbumName, parseTrackName, sortAlbums } from "../src/worker/library";
import type { TorboxItem } from "../src/worker/torbox";

function item(files: string[], extra: Partial<TorboxItem> = {}): TorboxItem {
  return {
    id: 7,
    name: "Item",
    download_finished: true,
    download_present: true,
    files: files.map((name, id) => ({ id, name })),
    ...extra,
  };
}

describe("parseAlbumName", () => {
  it.each([
    ["The Lanterns - Harbour Lights (2004) [FLAC]", undefined, "The Lanterns", "Harbour Lights", 2004],
    ["The Lanterns - 2004 - Harbour Lights", undefined, "The Lanterns", "Harbour Lights", 2004],
    ["2004 - Harbour Lights", "The Lanterns Discography", "The Lanterns", "Harbour Lights", 2004],
    ["The_Lanterns_-_Harbour_Lights_(320kbps)", undefined, "The Lanterns", "Harbour Lights", null],
    ["Harbour Lights (Live at Home)", undefined, null, "Harbour Lights (Live at Home)", null],
    ["1984", undefined, null, "1984", null],
  ])("reads %s", (raw, parent, artist, title, year) => {
    expect(parseAlbumName(raw, parent)).toEqual({ artist, title, year });
  });
});

describe("parseTrackName", () => {
  it.each([
    ["01 - Low Tide", false, { title: "Low Tide", disc: 1, number: 1 }],
    ["01. The Lanterns - Low Tide", false, { title: "Low Tide", disc: 1, number: 1 }],
    ["2-03 Low Tide", false, { title: "Low Tide", disc: 2, number: 3 }],
    ["04_Low_Tide", false, { title: "Low Tide", disc: 1, number: 4 }],
    ["12 Low Tide", true, { title: "Low Tide", disc: 1, number: 12 }],
    ["99 Boats", false, { title: "99 Boats", disc: 1, number: null }],
    ["1999", true, { title: "1999", disc: 1, number: null }],
  ])("reads %s", (base, allNumbered, expected) => {
    expect(parseTrackName(base, "The Lanterns", allNumbered, null)).toEqual(expected);
  });
});

describe("buildAlbums", () => {
  it("joins disc folders into one album in playing order", () => {
    const [album, ...rest] = buildAlbums("torrents", [
      item(["A - B/CD2/01 Three.mp3", "A - B/CD1/02 Two.mp3", "A - B/CD1/01 One.mp3", "A - B/cover.jpg"]),
    ]);
    expect(rest).toEqual([]);
    expect(album!.tracks.map((t) => t.title)).toEqual(["One", "Two", "Three"]);
    expect(album!.artUrls).toEqual(["/api/files/torrents/7/3"]);
  });

  it("splits a discography into its albums", () => {
    const albums = buildAlbums("torrents", [item(["A/2001 - X/01 a.flac", "A/1999 - Y/01 b.flac"])]);
    expect(sortAlbums(albums).map((a) => [a.artist, a.title])).toEqual([["A", "Y"], ["A", "X"]]);
    expect(albums.map((a) => a.download)).toEqual(Array(2).fill({ url: "/api/downloads/torrents/7", albums: 2 }));
  });

  it("ignores videos, unfinished items and items without files", () => {
    expect(
      buildAlbums("webdl", [
        item(["Film/film.mkv"]),
        item(["A - B/01 One.mp3"], { download_finished: false }),
        item([], { files: null }),
      ]),
    ).toEqual([]);
  });

  it("names a single loose file after the download, and marks formats browsers can't play", () => {
    const [album] = buildAlbums("webdl", [item(["song.wma"], { name: "A - B.wma" })]);
    expect(album).toMatchObject({ artist: "A", title: "B", tracks: [{ playable: false, format: "WMA" }] });
  });

  it("prefers a full TorBox album over a single saved Easynews FLAC track when collating", () => {
    const torbox = buildAlbums("torrents", [item(["Portishead - Dummy/01 Mysterons.mp3", "Portishead - Dummy/02 Sour Times.mp3"])]);
    const easynews = buildEasynewsAlbums([
      {
        id: "en-1",
        title: "Glory Box",
        artist: "Portishead",
        album: "Dummy",
        year: 1994,
        artUrl: null,
        filename: "11 Glory Box.flac",
        format: "FLAC",
        sizeBytes: 30_000_000,
        duration: null,
        directUrl: "https://members.easynews.com/dl/tok",
        addedAt: 1,
      },
    ]);
    const collated = collateAlbums([...easynews, ...torbox]);
    expect(collated).toHaveLength(1);
    expect(collated[0]!.id).toContain("torrents-");
    expect(collated[0]!.tracks).toHaveLength(2);
  });
});
