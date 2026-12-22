import { describe, expect, it } from "vitest";
import { applyDetails } from "../src/shared/details";
import { buildAlbums } from "../src/worker/library";
import { parseChplPayload } from "../src/worker/m4bChapters";

describe("audiobook classification & chapters", () => {
  it("classifies multi-chapter MP3 audiobooks automatically", () => {
    const albums = buildAlbums("torrents", [
      {
        id: 10,
        name: "Andy Weir - The Martian",
        download_finished: true,
        download_present: true,
        files: [
          { id: 1, name: "Andy Weir - The Martian/01 Chapter 1.mp3" },
          { id: 2, name: "Andy Weir - The Martian/02 Chapter 2.mp3" },
          { id: 3, name: "Andy Weir - The Martian/03 Chapter 3.mp3" },
          { id: 4, name: "Andy Weir - The Martian/04 Chapter 4.mp3" },
        ],
      },
    ]);
    expect(albums).toHaveLength(1);
    expect(albums[0]!.kind).toBe("audiobook");
    expect(albums[0]!.needsLookup).toBe(true);
  });

  it("classifies split MP3 audiobooks whose filenames repeat the book title", () => {
    const albums = buildAlbums("torrents", [
      {
        id: 12,
        name: "Andy Weir - The Martian",
        download_finished: true,
        download_present: true,
        files: Array.from({ length: 17 }, (_, i) => ({
          id: i + 1,
          name: `Andy Weir - The Martian/${String(i + 1).padStart(2, "0")} The Martian.mp3`,
        })),
      },
    ]);
    expect(albums).toHaveLength(1);
    expect(albums[0]!.kind).toBe("audiobook");
  });

  it("applies manual mediaKind override from AlbumDetails", () => {
    const [album] = buildAlbums("torrents", [
      {
        id: 11,
        name: "Andy Weir - The Martian",
        download_finished: true,
        download_present: true,
        files: [
          { id: 1, name: "Andy Weir - The Martian/01 Log Entry 1.mp3" },
          { id: 2, name: "Andy Weir - The Martian/02 Log Entry 2.mp3" },
        ],
      },
    ]);
    expect(album!.kind).toBe("music");

    const updated = applyDetails(album!, {
      kind: "edit",
      title: album!.title,
      artist: album!.artist,
      year: album!.year,
      artUrl: null,
      artPending: false,
      trackTitles: {},
      mediaKind: "audiobook",
    });
    expect(updated.kind).toBe("audiobook");
  });

  it("parses Nero chpl chapter atoms from M4B files", () => {
    const encoder = new TextEncoder();
    const ch1 = encoder.encode("Prologue");
    const ch2 = encoder.encode("Chapter 1: Sol 6");
    // version(1)=1, flags(3)=0, reserved(4)=0, count(4)=2
    const buf = new Uint8Array(12 + 8 + 1 + ch1.length + 8 + 1 + ch2.length);
    const view = new DataView(buf.buffer);
    buf[0] = 1;
    view.setUint32(8, 2, false);
    // Chapter 1 at 0s
    let off = 12;
    view.setBigUint64(off, 0n, false);
    buf[off + 8] = ch1.length;
    buf.set(ch1, off + 9);
    off += 9 + ch1.length;
    // Chapter 2 at 125.5s -> 125.5 * 1e7 = 1_255_000_000 ticks
    view.setBigUint64(off, 1_255_000_000n, false);
    buf[off + 8] = ch2.length;
    buf.set(ch2, off + 9);

    expect(parseChplPayload(buf)).toEqual([
      { title: "Prologue", startTime: 0 },
      { title: "Chapter 1: Sol 6", startTime: 125.5 },
    ]);
  });
});
