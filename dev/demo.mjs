// Runs the app against a stand-in TorBox with generated tones, so no account is needed.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { crc32, deflateSync } from "node:zlib";

const PORT = 8790;
const origin = `http://127.0.0.1:${PORT}`;
const album = (id, name, tracks, ext = "wav") => ({
  id,
  name,
  download_finished: true,
  download_present: true,
  files: tracks.map((track, i) => ({ id: i, name: `${name}/${String(i + 1).padStart(2, "0")} - ${track}.${ext}` })),
});
const items = [
  album(1, "The Lanterns - Harbour Lights (2004) [WAV]", ["Low Tide", "Paper Boats", "The Long Pier", "Gulls at Closing Time"]),
  album(2, "Marrow & Pine - Winter Kitchen (2019)", ["Kettle", "Frost on the Glass", "Second Helping"]),
  album(3, "Ada Quill - Night Bus (2011)", ["Top Deck", "Request Stop"]),
  album(4, "Ada Quill - Daylight Saving (2015)", ["Spring Forward", "Fall Back"]),
  album(5, "Old Tapes", ["Practice Room", "Untitled"], "wma"),
  album(6, "Mira Holt - The Salt Road (Audiobook)", ["Chapter 1", "Chapter 2", "Chapter 3", "Chapter 4"], "mp3"),
  album(7, "Tomas Reed - A Year of Tides", ["A Year of Tides"], "m4b"),
];
const COVER = 99;
for (const item of items.slice(1, 7)) item.files.push({ id: COVER, name: `${item.name}/cover.png` });
items[0].files.push(
  ...["Rain, Later Fair", "Home by Ten"].map((title, i) => ({
    id: 10 + i,
    name: `${items[0].name}/CD2/0${i + 1} - ${title}.wav`,
  })),
);

function tone(seed) {
  const rate = 8000;
  const samples = rate * 12;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    wav.writeInt16LE(Math.sin((i / rate) * 2 * Math.PI * (220 + (seed % 12) * 30)) * 6000, 44 + i * 2);
  }
  return wav;
}

/** A picture with soft bands of colour, different for each album. */
function cover(seed) {
  const size = 400;
  const rows = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = y * (size * 3 + 1) + 1 + x * 3;
      const wave = Math.sin((x * Math.cos(seed) + y * Math.sin(seed * 1.7)) / 48 + Math.sin(y / 90) * 2) * 0.5 + 0.5;
      for (let c = 0; c < 3; c++) rows[at + c] = 40 + 205 * wave * (0.5 + 0.5 * Math.sin(seed * 2.1 + c * 2.1 + y / 260));
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    const check = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    check.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, check]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const start = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([start, chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

let lookups = 0;
createServer((request, response) => {
  const url = new URL(request.url, origin);
  const reply = (data, detail = null) =>
    response.setHeader("Content-Type", "application/json").end(JSON.stringify({ success: true, error: null, detail, data }));
  if (url.pathname === "/v1/api/torrents/mylist") return reply(items);
  if (url.pathname.endsWith("/mylist")) return reply([]);
  if (url.pathname === "/v1/api/torrents/checkcached" && request.method === "POST") {
    let raw = "";
    request.on("data", (chunk) => (raw += chunk));
    request.on("end", () => {
      const { hashes = [] } = JSON.parse(raw || "{}");
      const cached = {};
      for (const hash of hashes.slice(0, 3)) {
        cached[hash] = {
          hash,
          name: "Demo Cached Release",
          files: [{ name: "Demo Album/01 - Track One.flac", size: 28_000_000 }],
        };
      }
      reply(cached);
    });
    return;
  }
  if (url.pathname === "/v1/api/torrents/createtorrent" && request.method === "POST") {
    const nextId = items.length + 1;
    items.push(album(nextId, `Added Release #${nextId} (2026) [WAV]`, ["Opening Track", "Second Track"]));
    return reply({ torrent_id: nextId, hash: "0".repeat(40) }, "Added demo album to library.");
  }
  if (url.pathname.endsWith("/requestdl")) {
    if (url.searchParams.has("zip_link")) return reply(`${origin}/album.zip`);
    const itemId =
      url.searchParams.get("torrent_id") ?? url.searchParams.get("web_id") ?? url.searchParams.get("usenet_id");
    return reply(`${origin}/file/${itemId}/${url.searchParams.get("file_id")}`);
  }
  if (url.pathname === "/album.zip") {
    // An empty but valid zip.
    const zip = Buffer.concat([Buffer.from("PK\x05\x06"), Buffer.alloc(18)]);
    return response.writeHead(200, { "Content-Type": "application/zip" }).end(zip);
  }
  if (url.pathname === "/ws/2/release-group") {
    // The real service is often briefly busy too.
    if ((lookups += 1) % 3 === 0) return response.writeHead(503).end();
    if (url.searchParams.has("artist") || !url.searchParams.get("query").includes("releasegroup:")) {
      const releases = [["Harbour Lights", "Album", 2003], ["Second Tide", "Album", 2006], ["Paper Boats", "Single", 2003]];
      const groups = releases.map(([title, type, year], i) => ({
        id: `${i + 1}1111111-1111-1111-1111-111111111111`,
        title,
        "primary-type": type,
        "first-release-date": String(year),
        "artist-credit": [{ name: "The Lanterns", artist: { id: "22222222-2222-2222-2222-222222222222" } }],
      }));
      return response.setHeader("Content-Type", "application/json").end(JSON.stringify({ "release-groups": groups }));
    }
    const known = url.searchParams.get("query").includes("Harbour Lights");
    const group = {
      id: "11111111-2222-3333-4444-555555555555",
      title: "Harbour Lights",
      "primary-type": "Album",
      "first-release-date": "2003-05-01",
      "artist-credit": [{ name: "The Lanterns" }],
    };
    response.setHeader("Content-Type", "application/json");
    return response.end(JSON.stringify({ "release-groups": known ? [group] : [] }));
  }
  if (url.pathname === "/advancedsearch.php") {
    const docs = [
      { identifier: "tide1998-05-14.sbd", creator: "The Lanterns", date: "1998-05-14T00:00:00Z", venue: "Pier Pavilion", coverage: "Whitby" },
      { identifier: "tide1999-07-02.aud", creator: "The Lanterns", date: "1999-07-02T00:00:00Z", venue: "Corn Exchange", coverage: "Leeds" },
    ];
    return response.setHeader("Content-Type", "application/json").end(JSON.stringify({ response: { docs } }));
  }
  if (url.pathname.startsWith("/metadata/")) {
    const metadata = { creator: "The Lanterns", date: "1998-05-14", venue: "Pier Pavilion", collection: ["etree"] };
    const files = ["Low Tide", "Paper Boats", "Encore"].map((title, i) => ({
      name: `d1t0${i + 1}.mp3`,
      format: "VBR MP3",
      title,
      track: String(i + 1),
    }));
    return response.setHeader("Content-Type", "application/json").end(JSON.stringify({ metadata, files }));
  }
  if (url.pathname.startsWith("/download/")) url.pathname = `/file/9/${url.pathname.match(/(\d)\.mp3$/)[1]}`;
  if (url.pathname === "/ws/2/artist") {
    const artists = [{ id: "22222222-2222-2222-2222-222222222222", name: "The Lanterns", country: "GB", tags: [{ name: "folk", count: 3 }] }];
    return response.setHeader("Content-Type", "application/json").end(JSON.stringify({ artists }));
  }
  if (url.pathname.startsWith("/ws/2/artist/")) {
    return response.setHeader("Content-Type", "application/json").end(JSON.stringify({ id: url.pathname.slice(13), name: "The Lanterns", country: "GB" }));
  }
  const [, id, file] = url.pathname.match(/^\/file\/(\d+)\/(\d+)$/) ?? [];
  if (!id) return response.writeHead(404).end();
  if (Number(file) === COVER) return response.writeHead(200, { "Content-Type": "image/png", "Access-Control-Allow-Origin": "*" }).end(cover(Number(id)));
  const body = tone(id * 3 + Number(file));
  const [, from, to] = request.headers.range?.match(/bytes=(\d+)-(\d*)/) ?? [];
  const start = Number(from ?? 0);
  const end = to ? Math.min(Number(to), body.length - 1) : body.length - 1;
  response.writeHead(from ? 206 : 200, {
    "Content-Type": "audio/wav",
    "Accept-Ranges": "bytes",
    "Content-Length": end - start + 1,
    ...(from && { "Content-Range": `bytes ${start}-${end}/${body.length}` }),
  });
  response.end(body.subarray(start, end + 1));
}).listen(PORT, "127.0.0.1", () => {
  const vars = { TORBOX_API_URL: origin, MUSICBRAINZ_URL: origin, ARCHIVE_URL: origin, TORBOX_API_KEY: "demo", DEV_USER_EMAIL: "demo@example.com" };
  const args = Object.entries(vars).flatMap(([key, value]) => ["--var", `${key}:${value}`]);
  const wrangler = spawn("npx", ["wrangler", "dev", "--port", "8787", ...args], { stdio: "inherit" });
  wrangler.on("exit", (code) => process.exit(code ?? 0));
});
