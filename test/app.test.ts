import { describe, expect, it } from "vitest";
import release from "../src/app/release.json";
import { isNewer, type AppRelease } from "../src/shared/app";
import worker, { type Env } from "../src/worker/index";

describe("phone app updates", () => {
  it("compares versions by number, not by letter", () => {
    expect(isNewer("1.10.0", "1.9.0")).toBe(true);
    expect(isNewer("2.0", "1.9.9")).toBe(true);
    expect(isNewer("1.0.0", "1.0.0")).toBe(false);
    expect(isNewer("1.0", "1.0.1")).toBe(false);
  });

  it("tells the app about the newest version and where to get it", async () => {
    const get = (path: string) =>
      worker.fetch(new Request(`http://localhost${path}`), { DEV_USER_EMAIL: "me@example.com" } as Env);
    const releases = "https://github.com/HarryTheDingle/debridspot/releases";
    const latest = (await (await get("/api/app")).json()) as AppRelease;
    expect(latest).toEqual({ ...release, page: `${releases}/tag/v${release.version}`, apk: "/api/app/android" });
    expect(release.version).toMatch(/^\d+\.\d+\.\d+$/);

    const file = await get(latest.apk);
    expect(file.status).toBe(302);
    expect(file.headers.get("Location")).toBe(`${releases}/download/v${release.version}/Sone.apk`);
  });
});
