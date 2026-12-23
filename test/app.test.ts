import { afterEach, describe, expect, it, vi } from "vitest";
import release from "../src/app/release.json";
import { isNewer } from "../src/shared/app";
import worker, { type Env } from "../src/worker/index";

describe("phone app updates", () => {
  afterEach(() => vi.restoreAllMocks());

  it("compares versions by number, not by letter", () => {
    expect(isNewer("1.10.0", "1.9.0")).toBe(true);
    expect(isNewer("2.0", "1.9.9")).toBe(true);
    expect(isNewer("1.0.0", "1.0.0")).toBe(false);
    expect(isNewer("1.0", "1.0.1")).toBe(false);
  });

  it("tells the app about the newest version and where to get it", async () => {
    const response = await worker.fetch(new Request("http://localhost/api/app"), { DEV_USER_EMAIL: "me@example.com" } as Env);
    expect(await response.json()).toEqual({
      ...release,
      page: `https://github.com/HarryTheDingle/debridspot/releases/tag/v${release.version}`,
    });
    expect(release.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("sends the Android app to the file GitHub built", async () => {
    const env = { DEV_USER_EMAIL: "me@example.com", GITHUB_TOKEN: "secret" } as Env;
    const get = (path: string) => worker.fetch(new Request(`http://localhost${path}`), env);
    const asked = vi.spyOn(globalThis, "fetch");
    asked.mockResolvedValueOnce(Response.json({ assets: [{ id: 1, name: "Sone.ipa" }, { id: 2, name: "Sone.apk" }] }));
    asked.mockResolvedValueOnce(new Response(null, { status: 302, headers: { Location: "https://files.example/sone" } }));

    expect(await (await get("/api/app")).json()).toMatchObject({ apk: "/api/app/android" });
    const found = await get("/api/app/android");
    expect(found.status).toBe(302);
    expect(found.headers.get("Location")).toBe("https://files.example/sone");
    expect(asked.mock.calls[1]![0]).toMatch(/\/assets\/2$/);

    asked.mockResolvedValueOnce(new Response(null, { status: 404 }));
    expect((await get("/api/app/android")).status).toBe(404);
  });
});
