import { describe, expect, it } from "vitest";
import type { Album, Track } from "../src/shared/types";
import { buildMediaMetadata } from "../src/shared/media";

describe("media session metadata", () => {
  const track: Track = {
    id: "t-1",
    title: "Glory Box",
    disc: 1,
    number: 11,
    format: "FLAC",
    playable: true,
    url: "/api/files/torrents/1/0",
  };

  const album: Album = {
    id: "a-1",
    title: "Dummy",
    artist: "Portishead",
    year: 1994,
    artUrls: ["https://coverartarchive.org/release-group/1/front-250", "/api/files/torrents/1/99"],
    tracks: [track],
    download: null,
    needsLookup: false,
    edited: false,
  };

  it("populates title, artist, album, and resolves relative artwork URLs", () => {
    expect(buildMediaMetadata(album, track, "https://music.example.com/#album/a-1")).toEqual({
      title: "Glory Box",
      artist: "Portishead",
      album: "Dummy",
      artwork: [
        { src: "https://coverartarchive.org/release-group/1/front-250" },
        { src: "https://music.example.com/api/files/torrents/1/99" },
      ],
    });
  });

  it("handles missing artist cleanly", () => {
    expect(buildMediaMetadata({ ...album, artist: null, artUrls: [] }, track, "https://music.example.com/")).toEqual({
      title: "Glory Box",
      artist: "",
      album: "Dummy",
      artwork: [],
    });
  });
});
