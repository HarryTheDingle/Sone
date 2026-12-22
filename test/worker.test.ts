import { generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { authenticate } from "../src/worker/auth";
import worker, { type Env } from "../src/worker/index";

const SITE = "https://music.example.com";
const access = { ACCESS_TEAM_DOMAIN: "https://team.cloudflareaccess.com", ACCESS_AUD: "aud-1" };
const local: Env = {
  DEV_USER_EMAIL: "me@example.com",
  TORBOX_API_KEY: "secret-key",
  ASSETS: { fetch: async () => new Response("page") },
};

let keys: Awaited<ReturnType<typeof generateKeyPair>>;
beforeAll(async () => {
  keys = await generateKeyPair("RS256");
});
afterEach(() => vi.unstubAllGlobals());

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
    const body = (await (await get("/api/library")).json()) as { albums: unknown[] };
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
        headers: { "Content-Type": "application/json" },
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
        headers: { "Content-Type": "application/json" },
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
});
