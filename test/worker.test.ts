import { generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { AlbumDetails } from "../src/shared/details";
import type { Album } from "../src/shared/types";
import { authenticate } from "../src/worker/auth";
import worker, { ListenerStore, type Env } from "../src/worker/index";

const SITE = "https://music.example.com";
const access = { ACCESS_TEAM_DOMAIN: "https://team.cloudflareaccess.com", ACCESS_AUD: "aud-1" };
const saved = new Map<string, AlbumDetails>();
const ownedItems = new Map<string, string>();
const libraryStores = new Map<string, ReturnType<typeof createLibraryStore>>();

function createLibraryStore(name: string) {
  const details = name === "household" ? saved : new Map<string, AlbumDetails>();
  const owners = name === "household" ? ownedItems : new Map<string, string>();
  const easynewsSaved = new Map<string, import("../src/shared/types").SavedEasynewsTrack>();
  const free = new Map<string, Album>();
  return {
    all: async () => Object.fromEntries(details),
    get: async (id: string) => details.get(id) ?? null,
    save: async (id: string, value: AlbumDetails) => void details.set(id, value),
    remove: async (id: string) => void details.delete(id),
    listEasynewsTracks: async () => [...easynewsSaved.values()],
    getEasynewsTrack: async (id: string) => easynewsSaved.get(id) ?? null,
    saveEasynewsTrack: async (track: import("../src/shared/types").SavedEasynewsTrack) => void easynewsSaved.set(track.id, track),
    removeEasynewsTrack: async (id: string) => void easynewsSaved.delete(id),
    freeAlbums: async () => [...free.values()],
    addFreeAlbum: async (album: Album) => void free.set(album.id, album),
    removeFreeAlbum: async (id: string) => void free.delete(id),
    claimItem: async (itemKey: string, email: string) => void owners.set(itemKey, email.toLowerCase()),
    getItemOwners: async () => Object.fromEntries(owners),
  };
}

function libraryStore(name: string) {
  const existing = libraryStores.get(name);
  if (existing) return existing;
  const created = createLibraryStore(name);
  libraryStores.set(name, created);
  return created;
}

/** Runs the real store on Node's SQLite, one per person as in production. */
const listeners = new Map<string, ListenerStore>();
function listenerStore(name: string): ListenerStore {
  const db = new DatabaseSync(":memory:");
  const exec = (query: string, ...values: SQLInputValue[]) => db.prepare(query).all(...values);
  const store = listeners.get(name) ?? new ListenerStore({ storage: { sql: { exec } } } as never, {});
  listeners.set(name, store);
  return store;
}
const local: Env = {
  LISTENERS: { getByName: listenerStore } as never,
  LIBRARY: { getByName: libraryStore } as never,
  DEV_USER_EMAIL: "me@example.com",
  TORBOX_API_KEY: "secret-key",
  ASSETS: { fetch: async () => new Response("page") },
};

let keys: Awaited<ReturnType<typeof generateKeyPair>>;
beforeAll(async () => {
  keys = await generateKeyPair("RS256");
});
afterEach(() => {
  vi.unstubAllGlobals();
  saved.clear();
  ownedItems.clear();
  libraryStores.clear();
  listeners.clear();
});

function torbox(reply: (url: URL) => unknown) {
  const calls: URL[] = [];
  vi.stubGlobal("fetch", async (input: URL) => {
    calls.push(input);
    return Response.json(reply(input));
  });
  return calls;
}

describe("sign-in", () => {
  async function check(claims: { iss?: string; aud?: string; exp?: string }, env = access) {
    const token = await new SignJWT({ email: "me@example.com" })
      .setProtectedHeader({ alg: "RS256" })
      .setIssuer(claims.iss ?? "https://team.cloudflareaccess.com")
      .setAudience(claims.aud ?? "aud-1")
      .setExpirationTime(claims.exp ?? "1h")
      .sign(keys.privateKey);
    const request = new Request(SITE, { headers: { "Cf-Access-Jwt-Assertion": token } });
    return authenticate(request, env, async () => keys.publicKey);
  }

  it("accepts a valid token, with or without https in the team domain", async () => {
    expect(await check({})).toEqual({ ok: true, email: "me@example.com" });
    expect(await check({}, { ...access, ACCESS_TEAM_DOMAIN: "team.cloudflareaccess.com/" })).toMatchObject({ ok: true });
  });

  it("refuses tokens for another app, another team, or that have expired", async () => {
    expect(await check({ aud: "other" })).toMatchObject({ status: 401 });
    expect(await check({ iss: "https://evil.example" })).toMatchObject({ status: 401 });
    expect(await check({ exp: "-1h" })).toMatchObject({ status: 401 });
  });

  it("refuses everyone, for pages and the API, until Access is configured", async () => {
    for (const path of ["/", "/api/library"]) {
      expect((await worker.fetch(new Request(SITE + path), local)).status).toBe(503);
    }
  });

  it("refuses requests without a token, even with the local sign-in set", async () => {
    expect((await worker.fetch(new Request(SITE), { ...local, ...access })).status).toBe(401);
  });
});

describe("api", () => {
  const get = (path: string, env = local) => worker.fetch(new Request(`http://localhost${path}`), env);

  it("lists albums from every source", async () => {
    const calls = torbox((url) => ({
      success: true,
      data: url.pathname.includes("torrents")
        ? [{ id: 1, name: "A - B", download_finished: true, download_present: true, files: [{ id: 0, name: "A - B/01 One.mp3" }] }]
        : null,
    }));
    const body = (await (await get("/api/library?fresh&scope=all")).json()) as { albums: unknown[] };
    expect(body.albums).toHaveLength(1);
    expect(calls.map((c) => c.pathname)).toEqual([
      "/v1/api/torrents/mylist",
      "/v1/api/webdl/mylist",
      "/v1/api/usenet/mylist",
    ]);
    expect(calls.every((c) => c.searchParams.get("bypass_cache") === "true")).toBe(true);
  });

  it("ignores plan-restricted usenet errors when listing the library", async () => {
    torbox((url) =>
      url.pathname.includes("usenet")
        ? { success: false, error: "PLAN_RESTRICTED_FEATURE", data: null }
        : {
            success: true,
            data: url.pathname.includes("torrents")
              ? [{ id: 1, name: "A - B", download_finished: true, download_present: true, files: [{ id: 0, name: "A - B/01 One.mp3" }] }]
              : [],
          },
    );
    const body = (await (await get("/api/library?scope=all")).json()) as { albums: unknown[] };
    expect(body.albums).toHaveLength(1);
  });

  it("redirects to a temporary link without exposing the key", async () => {
    const calls = torbox(() => ({ success: true, data: "https://cdn.example/one.mp3" }));
    const response = await get("/api/files/webdl/12/3");
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe("https://cdn.example/one.mp3");
    expect(calls[0]!.searchParams.get("web_id")).toBe("12");
    expect(JSON.stringify([...response.headers])).not.toContain("secret-key");
  });

  it("supports usenet file redirects", async () => {
    const calls = torbox(() => ({ success: true, data: "https://cdn.example/usenet.flac" }));
    const response = await get("/api/files/usenet/7/2");
    expect(response.status).toBe(302);
    expect(calls[0]!.pathname).toBe("/v1/api/usenet/requestdl");
    expect(calls[0]!.searchParams.get("usenet_id")).toBe("7");
  });

  it("gives a zip link for a whole download", async () => {
    const calls = torbox(() => ({ success: true, data: "https://cdn.example/album.zip" }));
    expect(await (await get("/api/downloads/torrents/12")).json()).toEqual({ url: "https://cdn.example/album.zip" });
    expect(Object.fromEntries(calls[0]!.searchParams)).toMatchObject({ torrent_id: "12", zip_link: "true" });
  });

  it("explains TorBox failures", async () => {
    torbox(() => ({ success: false, error: "BAD_TOKEN", data: null }));
    const response = await get("/api/library");
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: "TorBox didn't accept the API key. Check TORBOX_API_KEY in Cloudflare.",
    });
  });

  it("rejects malformed file addresses", async () => {
    expect((await get("/api/files/invalid/1/2")).status).toBe(404);
    expect((await get("/api/files/torrents/1/x")).status).toBe(404);
  });
});

describe("discover & search", () => {
  const get = (path: string, env = local) => worker.fetch(new Request(`http://localhost${path}`), env);

  it("searches MusicBrainz albums and artists", async () => {
    vi.stubGlobal("fetch", async (input: string | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/release-group")) {
        return Response.json({
          "release-groups": [
            {
              id: "11111111-1111-1111-1111-111111111111",
              title: "Dummy",
              "primary-type": "Album",
              "first-release-date": "1994-08-22",
              "artist-credit": [{ name: "Portishead", artist: { id: "22222222-2222-2222-2222-222222222222", name: "Portishead" } }],
            },
          ],
        });
      }
      return Response.json({
        artists: [
          {
            id: "22222222-2222-2222-2222-222222222222",
            name: "Portishead",
            country: "GB",
            tags: [{ name: "trip hop", count: 50 }],
          },
        ],
      });
    });

    const response = await get("/api/discover/search?q=portishead");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { albums: Array<{ title: string; year: number; artUrl: string }>; artists: Array<{ name: string }> };
    expect(body.albums[0]).toMatchObject({
      title: "Dummy",
      year: 1994,
      artUrl: "https://coverartarchive.org/release-group/11111111-1111-1111-1111-111111111111/front-250",
    });
    expect(body.artists[0]!.name).toBe("Portishead");
  });

  it("loads every page of a discography, trying again when MusicBrainz is busy", async () => {
    const id = "22222222-2222-2222-2222-222222222222";
    const group = (n: number) => ({ id: `g${n}`, title: `Album ${n}`, "primary-type": "Album", "secondary-types": n === 0 ? ["Live"] : [] });
    let busy = true;
    vi.stubGlobal("setTimeout", (run: () => void) => queueMicrotask(run));
    vi.stubGlobal("fetch", async (url: URL) => {
      if (url.pathname.endsWith(id)) return Response.json({ id, name: "Portishead" });
      if (busy) {
        busy = false;
        return new Response("", { status: 503 });
      }
      const offset = Number(url.searchParams.get("offset"));
      return Response.json({ "release-groups": Array.from({ length: offset ? 3 : 100 }, (_, i) => group(offset + i)) });
    });
    const { albums } = (await (await get(`/api/discover/artists/${id}`)).json()) as { albums: { id: string; artist: string; type: string }[] };
    expect(albums).toHaveLength(103);
    expect(albums.find((a) => a.id === "g0")).toMatchObject({ artist: "Portishead", type: "Live" });
  });

  it("rejects invalid artist UUIDs on discover/artists", async () => {
    expect((await get("/api/discover/artists/not-a-uuid")).status).toBe(400);
  });

  it("queries Knaben and enriches results with TorBox checkcached, sorting cached first", async () => {
    const hashA = "a".repeat(40);
    const hashB = "b".repeat(40);
    vi.stubGlobal("fetch", async (input: string | URL) => {
      const url = new URL(String(input));
      if (url.hostname === "api.knaben.org") {
        return Response.json({
          hits: [
            { title: "Portishead - Dummy [MP3]", hash: hashA, bytes: 100_000_000, seeders: 90, peers: 5, tracker: "TPB" },
            { title: "Portishead - Dummy [FLAC]", hash: hashB, bytes: 400_000_000, seeders: 12, peers: 1, tracker: "RuTracker" },
          ],
        });
      }
      if (url.pathname === "/v1/api/torrents/checkcached") {
        return Response.json({
          success: true,
          error: null,
          data: {
            [hashB]: {
              hash: hashB,
              files: [{ name: "Portishead - Dummy/01 Mysterons.flac", size: 32_000_000 }],
            },
          },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    const response = await get("/api/search?q=Portishead+Dummy");
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      torrents: Array<{ hash: string; cached: boolean; format: string; files: Array<{ name: string }> }>;
      sources: { knaben: string; easynews: string; torboxCache: string };
    };
    expect(body.sources).toEqual({ knaben: "ok", easynews: "unconfigured", torboxCache: "ok" });
    expect(body.torrents).toHaveLength(2);
    expect(body.torrents[0]).toMatchObject({ hash: hashB, cached: true, format: "FLAC" });
    expect(body.torrents[0]!.files).toEqual([{ name: "Portishead - Dummy/01 Mysterons.flac", sizeBytes: 32_000_000 }]);
    expect(body.torrents[1]).toMatchObject({ hash: hashA, cached: false, format: "MP3" });

    const cachedOnlyRes = await get("/api/search?q=Portishead+Dummy&cachedOnly=true");
    const cachedOnlyBody = (await cachedOnlyRes.json()) as { torrents: unknown[] };
    expect(cachedOnlyBody.torrents).toHaveLength(1);
  });

  it("adds a magnet link to TorBox via POST /api/torbox/add", async () => {
    let seenMethod = "";
    let seenMagnet = "";
    vi.stubGlobal("fetch", async (_input: string | URL, init?: RequestInit) => {
      seenMethod = init?.method ?? "";
      seenMagnet = String((init?.body as FormData)?.get("magnet") ?? "");
      return Response.json({
        success: true,
        error: null,
        detail: "Found Cached Torrent. Using Cached Torrent.",
        data: { torrent_id: 42, hash: "b".repeat(40) },
      });
    });

    const response = await worker.fetch(
      new Request("http://localhost/api/torbox/add", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost" },
        body: JSON.stringify({ type: "torrent", magnet: `magnet:?xt=urn:btih:${"b".repeat(40)}` }),
      }),
      local,
    );
    expect(response.status).toBe(201);
    expect(seenMethod).toBe("POST");
    expect(seenMagnet).toBe(`magnet:?xt=urn:btih:${"b".repeat(40)}`);
    expect(await response.json()).toEqual({
      ok: true,
      source: "torrents",
      id: 42,
      hash: "b".repeat(40),
      detail: "Found Cached Torrent. Using Cached Torrent.",
    });
  });

  it("validates POST /api/torbox/add payloads", async () => {
    const response = await worker.fetch(
      new Request("http://localhost/api/torbox/add", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost" },
        body: JSON.stringify({ type: "torrent", magnet: "not-a-magnet" }),
      }),
      local,
    );
    expect(response.status).toBe(400);
  });

  it("blocks non-Easynews hosts on /api/easynews/stream", async () => {
    const envWithEasynews: Env = { ...local, EASYNEWS_USERNAME: "u", EASYNEWS_PASSWORD: "p" };
    const evilTarget = btoa("https://evil.example/file.mp3").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const response = await get(`/api/easynews/stream?target=${evilTarget}`, envWithEasynews);
    expect(response.status).toBe(400);
  });

  it("collates duplicate FLAC and MP3 albums in /api/library, preferring FLAC first", async () => {
    torbox((url) => ({
      success: true,
      data: url.pathname.includes("torrents")
        ? [
            { id: 1, name: "Portishead - Dummy [MP3]", download_finished: true, download_present: true, files: [{ id: 0, name: "Portishead - Dummy [MP3]/01 Mysterons.mp3" }] },
            { id: 2, name: "Portishead - Dummy [FLAC]", download_finished: true, download_present: true, files: [{ id: 0, name: "Portishead - Dummy [FLAC]/01 Mysterons.flac" }] },
          ]
        : [],
    }));
    const body = (await (await get("/api/library?scope=all")).json()) as {
      albums: Array<{ title: string; tracks: Array<{ format: string }>; versions?: Array<{ format: string }> }>;
    };
    expect(body.albums).toHaveLength(1);
    expect(body.albums[0]!.tracks[0]!.format).toBe("FLAC");
    expect(body.albums[0]!.versions?.map((v) => v.format)).toEqual(["FLAC", "MP3"]);
  });

  it("saves Easynews tracks into the library and serves them in /api/library", async () => {
    const targetToken = btoa("https://members.easynews.com/dl/abc.flac/song.flac")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    const saveRes = await worker.fetch(
      new Request("http://localhost/api/easynews/library", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost" },
        body: JSON.stringify({
          id: "en-1",
          title: "Glory Box",
          artist: "Portishead",
          album: "Dummy",
          filename: "01 Glory Box.flac",
          format: "FLAC",
          targetToken,
        }),
      }),
      local,
    );
    expect(saveRes.status).toBe(201);

    torbox(() => ({ success: true, data: [] }));
    const lib = (await (await get("/api/library")).json()) as {
      albums: Array<{ title: string; artist: string; tracks: Array<{ url: string }> }>;
    };
    expect(lib.albums).toHaveLength(1);
    expect(lib.albums[0]).toMatchObject({ title: "Dummy", artist: "Portishead" });
    expect(lib.albums[0]!.tracks[0]!.url).toBe("/api/easynews/tracks/en-1");
  });
});

describe("album details", () => {
  const file = "http://localhost";
  function send(method: string, path: string, body?: unknown, origin = file) {
    const init = { method, headers: { Origin: origin }, body: body === undefined ? undefined : JSON.stringify(body) };
    return worker.fetch(new Request(file + path, init), local);
  }
  const group = (title: string, artist: string, extra = {}) => ({
    id: "mbid",
    title,
    "artist-credit": [{ name: artist }],
    "first-release-date": "2004-02-01",
    ...extra,
  });
  const album = { id: "torrents-1-A", title: "Harbour Lights (Deluxe)", artist: "Lanterns" };

  it("saves a match for the same artist and title, keeping the edition", async () => {
    torbox(() => ({
      "release-groups": [
        group("Harbour Lights Live", "The Lanterns"),
        group("Harbour Lights", "Someone Else"),
        group("Harbour Lights", "The Lanterns", { id: "single", "primary-type": "Single" }),
        group("Harbour Lights", "The Lanterns", { id: "album", "primary-type": "Album" }),
      ],
    }));
    expect(await (await send("POST", "/api/albums/lookup", album)).json()).toMatchObject({
      kind: "match",
      title: "Harbour Lights (Deluxe)",
      artist: "The Lanterns",
      year: 2004,
      artUrl: "https://coverartarchive.org/release-group/album/front-500",
    });
  });

  it("remembers when nothing matches, but not when lookups are unavailable", async () => {
    vi.stubGlobal("fetch", async () => new Response("slow down", { status: 503 }));
    expect((await send("POST", "/api/albums/lookup", album)).status).toBe(503);
    expect(saved.size).toBe(0);
    torbox(() => ({ "release-groups": [group("Other", "Other")] }));
    expect(await (await send("POST", "/api/albums/lookup", album)).json()).toMatchObject({ kind: "none" });
    expect(saved.size).toBe(1);
  });

  it("saves edits, and shows them in the library", async () => {
    const edit = { id: "torrents-1-A - B", title: "New", artist: "Me", year: null, trackTitles: { "torrents-1-0": "Uno" } };
    expect((await send("PUT", "/api/albums/details", edit)).status).toBe(200);
    torbox((url) => ({
      success: true,
      data: url.pathname.includes("torrents")
        ? [{ id: 1, name: "A - B", download_finished: true, download_present: true, files: [{ id: 0, name: "A - B/01 One.mp3" }] }]
        : [],
    }));
    const { albums } = (await (await worker.fetch(new Request(`${file}/api/library?scope=all`), local)).json()) as { albums: unknown[] };
    expect(albums).toMatchObject([{ title: "New", artist: "Me", edited: true, needsLookup: true, tracks: [{ title: "Uno" }] }]);
  });

  it("finds artwork for edited names without changing them", async () => {
    const edit = { ...album, title: "harbour lights", year: 1999, trackTitles: { a: "Uno" } };
    await send("PUT", "/api/albums/details", edit);
    torbox(() => ({ "release-groups": [group("Harbour Lights", "The Lanterns")] }));
    // A lookup of the names from before the edit is ignored.
    await send("POST", "/api/albums/lookup", album);
    expect(saved.get(album.id)).toMatchObject({ artUrl: null, artPending: true });
    await send("POST", "/api/albums/lookup", edit);
    const found = { kind: "edit", title: "harbour lights", year: 1999, artPending: false, artUrl: expect.stringContaining("mbid") };
    expect(saved.get(album.id)).toMatchObject(found);
    // Correcting only a song keeps the artwork.
    await send("PUT", "/api/albums/details", { ...edit, trackTitles: { a: "Dos" } });
    expect(saved.get(album.id)).toMatchObject({ ...found, trackTitles: { a: "Dos" } });
  });

  it("refuses changes from other sites and invalid edits", async () => {
    expect((await send("PUT", "/api/albums/details", {}, "https://evil.example")).status).toBe(403);
    expect((await send("PUT", "/api/albums/details", { ...album, title: " ", year: null, trackTitles: {} })).status).toBe(400);
    expect((await send("PUT", "/api/albums/details", { ...album, year: 20, trackTitles: {} })).status).toBe(400);
  });
});

describe("personal music", () => {
  async function call(method: string, path = "", body?: unknown, email = "me@example.com") {
    const init = { method, headers: { Origin: "http://localhost" }, body: body === undefined ? undefined : JSON.stringify(body) };
    const response = await worker.fetch(new Request(`http://localhost/api/me${path}`, init), { ...local, DEV_USER_EMAIL: email });
    return { status: response.status, body: response.status === 204 ? null : ((await response.json()) as any) };
  }

  it("keeps each person's music apart, whatever the case of their email", async () => {
    await call("PUT", "/favourites/torrents-1-0");
    await call("POST", "/playlists", { name: "Mine", trackIds: [] });
    await call("PUT", "/progress", { albumId: "torrents-1-Book", trackId: "torrents-1-0", time: 420, duration: 3600 });
    expect((await call("GET", "", undefined, "dad@example.com")).body).toEqual({
      favourites: [],
      playlists: [],
      wishlist: [],
      bookProgress: {},
    });
    const mine = (await call("GET", "", undefined, "Me@Example.com")).body;
    expect(mine.favourites).toEqual(["torrents-1-0"]);
    expect(mine.bookProgress["torrents-1-Book"]).toMatchObject({
      albumId: "torrents-1-Book",
      trackId: "torrents-1-0",
      time: 420,
      duration: 3600,
    });
  });

  it("adds and removes favourites, newest first", async () => {
    await call("PUT", "/favourites/torrents-1-0");
    await call("PUT", "/favourites/webdl-2-3");
    await call("PUT", "/favourites/torrents-1-0");
    expect((await call("GET")).body.favourites).toEqual(["webdl-2-3", "torrents-1-0"]);
    await call("DELETE", "/favourites/webdl-2-3");
    expect((await call("GET")).body.favourites).toEqual(["torrents-1-0"]);
  });

  it("creates, adds to, reorders and deletes playlists", async () => {
    const { body: list } = await call("POST", "/playlists", { name: " Road trip ", trackIds: ["torrents-1-0"] });
    expect(list).toMatchObject({ name: "Road trip" });
    await call("POST", `/playlists/${list.id}/tracks`, { trackId: "torrents-1-1" });
    const added = await call("POST", `/playlists/${list.id}/tracks`, { trackId: "torrents-1-1" });
    expect(added.body.trackIds).toEqual(["torrents-1-0", "torrents-1-1"]);
    await call("PUT", `/playlists/${list.id}`, { name: "Trip", trackIds: ["torrents-1-1", "torrents-1-0"] });
    expect((await call("GET")).body.playlists).toEqual([
      { id: list.id, name: "Trip", trackIds: ["torrents-1-1", "torrents-1-0"] },
    ]);
    expect((await call("DELETE", `/playlists/${list.id}`)).status).toBe(204);
    // Another device still showing it can't bring it back.
    expect((await call("PUT", `/playlists/${list.id}`, { name: "Trip", trackIds: [] })).status).toBe(400);
    expect((await call("GET")).body.playlists).toEqual([]);
  });

  it("counts a play once however often it is updated, within the days asked for", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 0, 1), toFake: ["Date"] });
    const play = (n: number, trackId: string, seconds: number) =>
      call("PUT", `/plays/00000000-0000-4000-8000-00000000000${n}`, { trackId, seconds });
    await play(1, "torrents-1-0", 100);
    vi.setSystemTime(Date.UTC(2026, 2, 1));
    await play(2, "torrents-1-1", 30);
    await play(2, "torrents-1-1", 90.4);
    await play(3, "torrents-1-1", 10);
    expect((await call("GET", "/stats")).body).toEqual({
      seconds: 200,
      plays: 3,
      tracks: [{ id: "torrents-1-1", plays: 2 }, { id: "torrents-1-0", plays: 1 }],
    });
    expect((await call("GET", "/stats?days=30")).body).toMatchObject({ seconds: 100, plays: 2 });
    vi.useRealTimers();
  });

  it("refuses unexpected values and unknown routes", async () => {
    expect((await call("PUT", "/favourites/nonsense")).status).toBe(400);
    expect((await call("POST", "/playlists", { name: "", trackIds: [] })).status).toBe(400);
    expect((await call("PUT", "/plays/nope", { trackId: "torrents-1-0", seconds: 5 })).status).toBe(400);
    expect((await call("GET", "/nothing")).status).toBe(404);
  });
});

describe("free music", () => {
  const call = (path: string, method = "GET", env = local) =>
    worker.fetch(new Request(`http://localhost/api/${path}`, { method, headers: { Origin: "http://localhost" } }), env);
  const show = {
    metadata: { title: "Band Live", creator: "Band", date: "1977-05-08", venue: "Barton Hall", collection: ["Band", "etree"] },
    files: [
      { name: "bd77-05-08d2t10.mp3", format: "VBR MP3", title: "Last", track: "10" },
      { name: "band d1t01.flac", format: "Flac", title: "Opener", track: "01" },
      { name: "band d1t01.mp3", format: "VBR MP3", title: "Opener", track: "01" },
      { name: "bd1977-05-08t03.mp3", format: "VBR MP3", title: "No disc", track: "03" },
      { name: "bd77-05-08 Disc 3 - 04.mp3", format: "VBR MP3", title: "Spelled out", track: "04" },
    ],
  };

  it("searches the live music archive with nothing but plain words", async () => {
    const calls = torbox(() => ({ response: { docs: [{ identifier: "band1977.sbd", creator: ["Band", "Guest"], date: "1977-05-08T00:00:00Z", venue: "Barton Hall", coverage: "Ithaca, NY" }] } }));
    const result = await (await call(`free?q=${encodeURIComponent('Band) OR mediatype:"movies"')}`)).json();
    expect(result).toMatchObject({
      albums: [{ site: "archive", id: "band1977.sbd", title: "Barton Hall, 1977-05-08", artist: "Band", year: 1977, detail: "Ithaca, NY" }],
      sites: { archive: "ok", jamendo: "unconfigured" },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.searchParams.get("q")).toBe(
      ["collection:etree", "mediatype:etree", ...["band", "or", "mediatype", "movies"].map((w) => `(title:${w} OR creator:${w} OR coverage:${w})`)].join(" AND "),
    );
  });

  it("adds a show to the library, and its songs can be favourites", async () => {
    vi.stubGlobal("fetch", async (url: URL) => Response.json(url.host === "archive.org" ? show : { success: true, data: [] }));
    expect((await call("free/archive/band1977.sbd", "PUT")).status).toBe(200);
    const { albums } = (await (await call("library")).json()) as { albums: Album[] };
    expect(albums).toMatchObject([
      {
        id: "archive-band1977.sbd",
        download: null,
        tracks: [
          { id: "archive-band1977.sbd-0", title: "Opener", disc: 1, number: 1, url: "https://archive.org/download/band1977.sbd/band%20d1t01.mp3" },
          { title: "Spelled out", disc: 3, number: 4 },
          { title: "Last", disc: 2, number: 10 },
          { title: "No disc", disc: 1, number: 3 },
        ],
      },
    ]);
    expect((await call("me/favourites/archive-band1977.sbd-0", "PUT")).status).toBe(204);
    await call("free/archive/band1977.sbd", "DELETE");
    expect(await (await call("library")).json()).toEqual({ albums: [] });
  });

  it("refuses anything outside the live music collection", async () => {
    torbox(() => ({ ...show, metadata: { ...show.metadata, collection: ["opensource_audio"] } }));
    expect((await call("free/archive/something", "PUT")).status).toBe(400);
    expect(await libraryStore("profile:me@example.com").freeAlbums()).toHaveLength(0);
  });

  it("merges Jamendo results, and carries on when one site fails", async () => {
    const env = { ...local, JAMENDO_CLIENT_ID: "id" };
    const album = { id: "5", name: "Open", artist_name: "Free Band", releasedate: "2012-01-01", image: "https://img/5" };
    vi.stubGlobal("fetch", async (url: URL) =>
      url.host === "archive.org" ? new Response("", { status: 500 }) : Response.json({ headers: { status: "success" }, results: [{ ...album, tracks: [{ id: "9", name: "One", position: "1", audio: "https://audio/9" }] }] }),
    );
    expect(await (await call("free?q=open", "GET", env)).json()).toMatchObject({
      albums: [{ site: "jamendo", id: "5", title: "Open", artist: "Free Band", year: 2012 }],
      sites: { archive: "error", jamendo: "ok" },
    });
    expect(await (await call("free/jamendo/5", "GET", env)).json()).toMatchObject({
      id: "jamendo-5",
      tracks: [{ id: "jamendo-5-0", title: "One", url: "https://audio/9" }],
    });
    torbox(() => ({ headers: { status: "failed", code: 5 }, results: [] }));
    expect((await call("free/jamendo/5", "GET", env)).status).toBe(502);
  });

  it("keeps a wishlist", async () => {
    const id = "11111111-1111-1111-1111-111111111111";
    const wish = (method: string, body?: unknown) =>
      worker.fetch(new Request(`http://localhost/api/me/wishlist/${id}`, { method, headers: { Origin: "http://localhost" }, body: body && JSON.stringify(body) } as RequestInit), local);
    await wish("PUT", { title: "Dummy", artist: "Portishead", artistId: "x", year: 1994, type: "Album", artUrl: "https://evil.example" });
    const mine = async () => ((await (await call("me")).json()) as { wishlist: unknown[] }).wishlist;
    expect(await mine()).toEqual([
      { id, title: "Dummy", artist: "Portishead", artistId: null, year: 1994, type: "Album", artUrl: `https://coverartarchive.org/release-group/${id}/front-250` },
    ]);
    await wish("DELETE");
    expect(await mine()).toEqual([]);
  });
});

describe("profiles", () => {
  const alice: Env = { ...local, DEV_USER_EMAIL: "alice.smith@example.com" };
  const bob: Env = { ...local, DEV_USER_EMAIL: "bob@example.com" };

  it("returns profile metadata derived from the signed-in email", async () => {
    const res = await worker.fetch(new Request("http://localhost/api/profile"), alice);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      email: "alice.smith@example.com",
      name: "Alice Smith",
      initials: "AS",
    });
  });

  it("isolates saved Easynews tracks per email profile", async () => {
    torbox(() => ({ success: true, data: [] }));
    const targetToken = btoa("https://members.easynews.com/dl/abc.flac/song.flac")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    const saveRes = await worker.fetch(
      new Request("http://localhost/api/easynews/library", {
        method: "POST",
        headers: { Origin: "http://localhost", "Content-Type": "application/json" },
        body: JSON.stringify({
          id: "en-alice-1",
          title: "Glory Box",
          artist: "Portishead",
          album: "Dummy",
          filename: "01 Glory Box.flac",
          format: "FLAC",
          targetToken,
        }),
      }),
      alice,
    );
    expect(saveRes.status).toBe(201);

    const aliceLib = (await (await worker.fetch(new Request("http://localhost/api/library"), alice)).json()) as { albums: Album[] };
    const bobLib = (await (await worker.fetch(new Request("http://localhost/api/library"), bob)).json()) as { albums: Album[] };
    expect(aliceLib.albums).toHaveLength(1);
    expect(aliceLib.albums[0]!.title).toBe("Dummy");
    expect(bobLib.albums).toHaveLength(0);
  });

  it("splits TorBox additions by email and allows viewing all household items with scope=all", async () => {
    vi.stubGlobal("fetch", async (input: string | URL) => {
      const url = new URL(String(input));
      if (url.pathname === "/v1/api/torrents/createtorrent") {
        return Response.json({ success: true, data: { torrent_id: 42 } });
      }
      if (url.pathname === "/v1/api/torrents/mylist") {
        return Response.json({
          success: true,
          data: [
            { id: 42, name: "Alice Artist - Alice Album", download_finished: true, download_present: true, files: [{ id: 0, name: "01 Track.mp3" }] },
            { id: 99, name: "Shared Artist - Legacy Album", download_finished: true, download_present: true, files: [{ id: 0, name: "01 Track.mp3" }] },
          ],
        });
      }
      return Response.json({ success: true, data: [] });
    });

    const addRes = await worker.fetch(
      new Request("http://localhost/api/torbox/add", {
        method: "POST",
        headers: { Origin: "http://localhost", "Content-Type": "application/json" },
        body: JSON.stringify({ type: "torrent", magnet: "magnet:?xt=urn:btih:" + "a".repeat(40) }),
      }),
      alice,
    );
    expect(addRes.status).toBe(201);

    const aliceLib = (await (await worker.fetch(new Request("http://localhost/api/library"), alice)).json()) as { albums: Album[] };
    expect(aliceLib.albums.map((a) => a.title)).toEqual(["Alice Album"]);

    const bobMine = (await (await worker.fetch(new Request("http://localhost/api/library"), bob)).json()) as { albums: Album[] };
    expect(bobMine.albums).toEqual([]);

    // Bob can also add the same TorBox album independently without removing it from Alice's profile.
    await worker.fetch(
      new Request("http://localhost/api/torbox/add", {
        method: "POST",
        headers: { Origin: "http://localhost", "Content-Type": "application/json" },
        body: JSON.stringify({ type: "torrent", magnet: "magnet:?xt=urn:btih:" + "a".repeat(40) }),
      }),
      bob,
    );
    const bobAfterAdd = (await (await worker.fetch(new Request("http://localhost/api/library"), bob)).json()) as { albums: Album[] };
    expect(bobAfterAdd.albums.map((a) => a.title)).toEqual(["Alice Album"]);
    const aliceStillHas = (await (await worker.fetch(new Request("http://localhost/api/library"), alice)).json()) as { albums: Album[] };
    expect(aliceStillHas.albums.map((a) => a.title)).toEqual(["Alice Album"]);

    const bobAll = (await (await worker.fetch(new Request("http://localhost/api/library?scope=all"), bob)).json()) as { albums: Album[] };
    expect(bobAll.albums.map((a) => a.title)).toEqual(["Alice Album", "Legacy Album"]);
  });
});
