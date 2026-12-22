import type { Chapter } from "../shared/types";

const decoder = new TextDecoder("utf-8", { fatal: false });
const HEAD_BYTES = 65_536;
const TAIL_BYTES = 1_048_576;
const MAX_MOOV_BYTES = 4 * 1024 * 1024;

interface Box {
  type: string;
  offset: number;
  headerSize: number;
  size: number;
}

function readU32(view: DataView, offset: number): number {
  return view.getUint32(offset, false);
}

function readU64(view: DataView, offset: number): number {
  const hi = view.getUint32(offset, false);
  const lo = view.getUint32(offset + 4, false);
  return hi * 4294967296 + lo;
}

function readType(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(bytes[offset]!, bytes[offset + 1]!, bytes[offset + 2]!, bytes[offset + 3]!);
}

function listBoxes(bytes: Uint8Array, start = 0, end = bytes.length): Box[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const boxes: Box[] = [];
  let pos = start;
  while (pos + 8 <= end) {
    let size = readU32(view, pos);
    const type = readType(bytes, pos + 4);
    let headerSize = 8;
    if (size === 1) {
      if (pos + 16 > end) break;
      size = readU64(view, pos + 8);
      headerSize = 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < headerSize) break;
    boxes.push({ type, offset: pos, headerSize, size });
    if (pos + size > end) break;
    pos += size;
  }
  return boxes;
}

function findBox(bytes: Uint8Array, type: string, start = 0, end = bytes.length): Box | null {
  for (const box of listBoxes(bytes, start, end)) {
    if (box.type === type) return box;
  }
  return null;
}

/** Parses a Nero `chpl` box payload (bytes after the 8-byte box header). */
export function parseChplPayload(payload: Uint8Array): Chapter[] {
  if (payload.length < 5) return [];
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const version = payload[0]!;
  let pos = 4; // version(1) + flags(3)
  let count = 0;
  if (version === 1) {
    if (payload.length < 9) return [];
    pos += 4; // reserved
    count = payload[pos]!;
    // Some writers store a 32-bit count for v1 (first 3 bytes 0, 4th byte count) vs 1-byte count
    if (pos + 4 <= payload.length && payload[pos] === 0 && payload[pos + 1] === 0 && payload[pos + 2] === 0) {
      count = readU32(view, pos);
      pos += 4;
    } else {
      pos += 1;
    }
  } else {
    count = payload[pos]!;
    pos += 1;
  }

  const chapters: Chapter[] = [];
  for (let i = 0; i < count && pos + 9 <= payload.length; i++) {
    const ticks = readU64(view, pos);
    pos += 8;
    const len = payload[pos]!;
    pos += 1;
    if (pos + len > payload.length) break;
    const rawTitle = decoder.decode(payload.subarray(pos, pos + len)).trim();
    pos += len;
    chapters.push({
      title: rawTitle || `Chapter ${i + 1}`,
      startTime: Math.max(0, Math.round((ticks / 1e7) * 10) / 10),
    });
  }
  return chapters;
}

interface QuickTimeTrackInfo {
  starts: number[];
  offsets: number[];
  sizes: number[];
}

function parseQuickTimeChapterTrack(bytes: Uint8Array, moovStart: number, moovEnd: number): QuickTimeTrackInfo | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (const trak of listBoxes(bytes, moovStart, moovEnd)) {
    if (trak.type !== "trak") continue;
    const trakStart = trak.offset + trak.headerSize;
    const trakEnd = Math.min(moovEnd, trak.offset + trak.size);
    const mdia = findBox(bytes, "mdia", trakStart, trakEnd);
    if (!mdia) continue;
    const mdiaStart = mdia.offset + mdia.headerSize;
    const mdiaEnd = Math.min(trakEnd, mdia.offset + mdia.size);

    const hdlr = findBox(bytes, "hdlr", mdiaStart, mdiaEnd);
    if (!hdlr || hdlr.offset + hdlr.headerSize + 12 > mdiaEnd) continue;
    const handler = readType(bytes, hdlr.offset + hdlr.headerSize + 8);
    if (handler !== "text" && handler !== "sbtl") continue;

    const mdhd = findBox(bytes, "mdhd", mdiaStart, mdiaEnd);
    if (!mdhd) continue;
    const mdhdPos = mdhd.offset + mdhd.headerSize;
    const mdhdVer = bytes[mdhdPos]!;
    const timescale = mdhdVer === 1 ? readU32(view, mdhdPos + 20) : readU32(view, mdhdPos + 12);
    if (!timescale) continue;

    const minf = findBox(bytes, "minf", mdiaStart, mdiaEnd);
    if (!minf) continue;
    const stbl = findBox(bytes, "stbl", minf.offset + minf.headerSize, Math.min(mdiaEnd, minf.offset + minf.size));
    if (!stbl) continue;
    const stblStart = stbl.offset + stbl.headerSize;
    const stblEnd = Math.min(mdiaEnd, stbl.offset + stbl.size);

    const stts = findBox(bytes, "stts", stblStart, stblEnd);
    if (!stts) continue;
    const sttsPos = stts.offset + stts.headerSize;
    if (sttsPos + 8 > stblEnd) continue;
    const entryCount = readU32(view, sttsPos + 4);
    const starts: number[] = [];
    let cursor = 0;
    let p = sttsPos + 8;
    for (let i = 0; i < entryCount && p + 8 <= stblEnd; i++) {
      const sampleCount = readU32(view, p);
      const sampleDelta = readU32(view, p + 4);
      p += 8;
      for (let j = 0; j < sampleCount && starts.length < 500; j++) {
        starts.push(Math.round((cursor / timescale) * 10) / 10);
        cursor += sampleDelta;
      }
    }
    if (starts.length === 0) continue;

    const offsets: number[] = [];
    const stco = findBox(bytes, "stco", stblStart, stblEnd);
    const co64 = !stco ? findBox(bytes, "co64", stblStart, stblEnd) : null;
    if (stco && stco.offset + stco.headerSize + 8 <= stblEnd) {
      const count = readU32(view, stco.offset + stco.headerSize + 4);
      let op = stco.offset + stco.headerSize + 8;
      for (let i = 0; i < count && op + 4 <= stblEnd && offsets.length < starts.length; i++) {
        offsets.push(readU32(view, op));
        op += 4;
      }
    } else if (co64 && co64.offset + co64.headerSize + 8 <= stblEnd) {
      const count = readU32(view, co64.offset + co64.headerSize + 4);
      let op = co64.offset + co64.headerSize + 8;
      for (let i = 0; i < count && op + 8 <= stblEnd && offsets.length < starts.length; i++) {
        offsets.push(readU64(view, op));
        op += 8;
      }
    }

    const sizes: number[] = [];
    const stsz = findBox(bytes, "stsz", stblStart, stblEnd);
    if (stsz && stsz.offset + stsz.headerSize + 12 <= stblEnd) {
      const uniform = readU32(view, stsz.offset + stsz.headerSize + 4);
      const count = readU32(view, stsz.offset + stsz.headerSize + 8);
      if (uniform > 0) {
        for (let i = 0; i < Math.min(count, starts.length); i++) sizes.push(uniform);
      } else {
        let sp = stsz.offset + stsz.headerSize + 12;
        for (let i = 0; i < count && sp + 4 <= stblEnd && sizes.length < starts.length; i++) {
          sizes.push(readU32(view, sp));
          sp += 4;
        }
      }
    }

    return { starts, offsets, sizes };
  }
  return null;
}

/** Parses chapters directly from a `moov` box buffer (supports Nero `chpl` and QuickTime text tracks). */
export async function parseChaptersFromMoov(
  moovBytes: Uint8Array,
  fetchRange?: (start: number, end: number) => Promise<Uint8Array | null>,
): Promise<Chapter[]> {
  const root = findBox(moovBytes, "moov");
  const start = root ? root.offset + root.headerSize : 0;
  const end = root ? Math.min(moovBytes.length, root.offset + root.size) : moovBytes.length;

  // 1. Prefer Nero `chpl` atom (self-contained titles + timestamps inside moov -> udta -> chpl)
  const udta = findBox(moovBytes, "udta", start, end);
  if (udta) {
    const chpl = findBox(moovBytes, "chpl", udta.offset + udta.headerSize, Math.min(end, udta.offset + udta.size));
    if (chpl) {
      const payload = moovBytes.subarray(chpl.offset + chpl.headerSize, Math.min(end, chpl.offset + chpl.size));
      const chapters = parseChplPayload(payload);
      if (chapters.length > 0) return chapters;
    }
  }

  // 2. Fallback: QuickTime text chapter track
  const qt = parseQuickTimeChapterTrack(moovBytes, start, end);
  if (!qt) return [];

  const titles: string[] = [];
  if (fetchRange && qt.offsets.length === qt.starts.length && qt.sizes.length === qt.starts.length) {
    const minOff = Math.min(...qt.offsets);
    const maxEnd = Math.max(...qt.offsets.map((o, i) => o + (qt.sizes[i] ?? 0)));
    // Only fetch titles when all chapter text samples fit in a small contiguous range (<= 128 KB).
    if (maxEnd > minOff && maxEnd - minOff <= 131_072) {
      const sampleBuf = await fetchRange(minOff, maxEnd - 1);
      if (sampleBuf) {
        const sv = new DataView(sampleBuf.buffer, sampleBuf.byteOffset, sampleBuf.byteLength);
        for (let i = 0; i < qt.starts.length; i++) {
          const rel = qt.offsets[i]! - minOff;
          const sz = qt.sizes[i]!;
          if (rel >= 0 && rel + 2 <= sampleBuf.length && sz >= 2) {
            const strLen = sv.getUint16(rel, false);
            const sliceEnd = Math.min(sampleBuf.length, rel + 2 + strLen);
            const text = decoder.decode(sampleBuf.subarray(rel + 2, sliceEnd)).trim();
            titles.push(text || `Chapter ${i + 1}`);
          } else {
            titles.push(`Chapter ${i + 1}`);
          }
        }
      }
    }
  }

  return qt.starts.map((startTime, i) => ({
    title: titles[i] || `Chapter ${i + 1}`,
    startTime,
  }));
}

function parseTotalSize(contentRange: string | null): number | null {
  const match = contentRange?.match(/\/(\d+)$/);
  return match ? Number(match[1]) : null;
}

/** Extracts chapters from a remote MP4/M4B URL using minimal HTTP Range requests. */
export async function extractChaptersFromUrl(url: string): Promise<Chapter[]> {
  const fetchRange = async (start: number, end: number): Promise<Uint8Array | null> => {
    const res = await fetch(url, {
      headers: { Range: `bytes=${start}-${end}` },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok && res.status !== 206) return null;
    return new Uint8Array(await res.arrayBuffer());
  };

  const headRes = await fetch(url, {
    headers: { Range: `bytes=0-${HEAD_BYTES - 1}` },
    signal: AbortSignal.timeout(12_000),
  });
  if (!headRes.ok && headRes.status !== 206) return [];

  const totalSize = parseTotalSize(headRes.headers.get("Content-Range"));
  const head = new Uint8Array(await headRes.arrayBuffer());
  if (head.length < 12) return [];

  // Walk top-level boxes in the head chunk to find `moov`
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  let pos = 0;
  let moovOffset: number | null = null;
  let moovSize: number | null = null;

  while (pos + 8 <= head.length) {
    let size = readU32(view, pos);
    const type = readType(head, pos + 4);
    let headerSize = 8;
    if (size === 1) {
      if (pos + 16 > head.length) break;
      size = readU64(view, pos + 8);
      headerSize = 16;
    } else if (size === 0 && totalSize) {
      size = totalSize - pos;
    }
    if (size < headerSize) break;
    if (type === "moov") {
      moovOffset = pos;
      moovSize = size;
      break;
    }
    pos += size;
  }

  let moovBytes: Uint8Array | null = null;
  if (moovOffset !== null && moovSize !== null && moovSize <= MAX_MOOV_BYTES) {
    if (moovOffset + moovSize <= head.length) {
      moovBytes = head.subarray(moovOffset, moovOffset + moovSize);
    } else {
      moovBytes = await fetchRange(moovOffset, moovOffset + moovSize - 1);
    }
  } else if (totalSize && totalSize > HEAD_BYTES) {
    // `moov` is typically at the end of the file when not faststarted.
    const tailStart = Math.max(0, totalSize - TAIL_BYTES);
    const tail = await fetchRange(tailStart, totalSize - 1);
    if (tail) {
      // Scan for `moov` signature inside tail chunk
      for (let i = 4; i + 4 <= tail.length; i++) {
        if (tail[i] === 0x6d && tail[i + 1] === 0x6f && tail[i + 2] === 0x6f && tail[i + 3] === 0x76) {
          const boxStart = i - 4;
          const tv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
          const sz = readU32(tv, boxStart);
          if (sz >= 16 && boxStart + sz <= tail.length) {
            moovBytes = tail.subarray(boxStart, boxStart + sz);
            break;
          }
        }
      }
    }
  }

  if (!moovBytes) return [];
  return parseChaptersFromMoov(moovBytes, fetchRange);
}
