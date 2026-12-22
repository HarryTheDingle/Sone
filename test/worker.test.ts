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
