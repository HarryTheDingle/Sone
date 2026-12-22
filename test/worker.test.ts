import { generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { AlbumDetails } from "../src/shared/details";
import { authenticate } from "../src/worker/auth";
import worker, { ListenerStore, type Env } from "../src/worker/index";

const SITE = "https://music.example.com";
const access = { ACCESS_TEAM_DOMAIN: "https://team.cloudflareaccess.com", ACCESS_AUD: "aud-1" };
const saved = new Map<string, AlbumDetails>();
const library = {
  all: async () => Object.fromEntries(saved),
  get: async (id: string) => saved.get(id) ?? null,
  save: async (id: string, details: AlbumDetails) => void saved.set(id, details),
  remove: async (id: string) => void saved.delete(id),
};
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
  LIBRARY: { getByName: () => library } as never,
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
    const body = (await (await get("/api/library?fresh")).json()) as { albums: unknown[] };
    expect(body.albums).toHaveLength(1);
    expect(calls.map((c) => c.pathname)).toEqual(["/v1/api/torrents/mylist", "/v1/api/webdl/mylist"]);
    expect(calls.every((c) => c.searchParams.get("bypass_cache") === "true")).toBe(true);
  });

  it("redirects to a temporary link without exposing the key", async () => {
    const calls = torbox(() => ({ success: true, data: "https://cdn.example/one.mp3" }));
    const response = await get("/api/files/webdl/12/3");
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe("https://cdn.example/one.mp3");
    expect(calls[0]!.searchParams.get("web_id")).toBe("12");
    expect(JSON.stringify([...response.headers])).not.toContain("secret-key");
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
    expect((await get("/api/files/usenet/1/2")).status).toBe(404);
    expect((await get("/api/files/torrents/1/x")).status).toBe(404);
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
    const { albums } = (await (await worker.fetch(new Request(`${file}/api/library`), local)).json()) as { albums: unknown[] };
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
    expect((await call("GET", "", undefined, "dad@example.com")).body).toEqual({ favourites: [], playlists: [] });
    expect((await call("GET", "", undefined, "Me@Example.com")).body.favourites).toEqual(["torrents-1-0"]);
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
