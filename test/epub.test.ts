import { describe, expect, it } from "vitest";
import { locateByProgress, parseEpub, progressOfLocation } from "../src/shared/epub";
import type { Album } from "../src/shared/types";
import { buildAlbums, collectEpubs, linkEpubsToAudiobooks } from "../src/worker/library";

/** Builds a minimal valid uncompressed (stored) ZIP file from path -> UTF-8 string entries. */
function makeStoredZip(files: Record<string, string>): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const [name, content] of Object.entries(files)) {
    const nameBytes = enc.encode(name);
    const dataBytes = enc.encode(content);

    const local = new Uint8Array(30 + nameBytes.length + dataBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 0, true); // stored
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(dataBytes, 30 + nameBytes.length);
    localParts.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralParts.push(central);

    offset += local.length;
  }

  const cdSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, centralParts.length, true);
  ev.setUint16(10, centralParts.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const total = offset + cdSize + eocd.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

describe("EPUB parser & sync", () => {
  it("parses chapters, titles, and word offsets from a valid EPUB", async () => {
    const zip = makeStoredZip({
      "META-INF/container.xml": `<?xml version="1.0"?><container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>`,
      "OEBPS/content.opf": `<?xml version="1.0"?>
        <package><metadata><dc:title>The Wager</dc:title><dc:creator>David Grann</dc:creator></metadata>
        <manifest>
          <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
          <item id="ch2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
        </manifest>
        <spine><itemref idref="ch1"/><itemref idref="ch2"/></spine></package>`,
      "OEBPS/ch1.xhtml": `<html><body><h1>Chapter One</h1><p>One two three four five.</p><p>Six seven eight nine ten.</p></body></html>`,
      "OEBPS/ch2.xhtml": `<html><body><h1>Chapter Two</h1><p>Eleven twelve thirteen fourteen fifteen.</p></body></html>`,
    });

    const book = await parseEpub(zip);
    expect(book.title).toBe("The Wager");
    expect(book.author).toBe("David Grann");
    expect(book.chapters).toHaveLength(2);
    expect(book.chapters[0]!.title).toBe("Chapter One");
    expect(book.chapters[0]!.paragraphs).toEqual(["Chapter One", "One two three four five.", "Six seven eight nine ten."]);
    expect(book.totalWords).toBeGreaterThan(15);

    const loc = locateByProgress(book, 0.9);
    expect(loc.chapterIndex).toBe(1);
    const frac = progressOfLocation(book, 1, 0);
    expect(frac).toBeGreaterThan(0.5);
    expect(frac).toBeLessThan(1);
  });

  it("detects bundled EPUBs and links standalone EPUBs to matching audiobooks", () => {
    const bundled = buildAlbums("torrents", [
      {
        id: 10,
        name: "The Wager Audiobook",
        download_finished: true,
        download_present: true,
        files: [
          { id: 1, name: "The Wager/The Wager.m4b" },
          { id: 2, name: "The Wager/The Wager.epub" },
        ],
      },
    ]);
    expect(bundled[0]?.epubUrl).toBe("/api/files/torrents/10/2");

    const epubs = collectEpubs("torrents", [
      {
        id: 22,
        name: "David Grann - The Wager (EPUB)",
        download_finished: true,
        download_present: true,
        files: [{ id: 9, name: "The Wager.epub" }],
      },
    ]);
    const bookOnly: Album = {
      id: "torrents-11-wager",
      title: "The Wager",
      artist: "David Grann",
      year: 2023,
      artUrls: [],
      tracks: [],
      download: null,
      needsLookup: false,
      edited: false,
      kind: "audiobook",
    };
    const linked = linkEpubsToAudiobooks([bookOnly], epubs);
    expect(linked[0]?.epubUrl).toBe("/api/files/torrents/22/9");
  });
});
