import { describe, expect, it } from "vitest";
import release from "../src/app/release.json";
import { isNewer } from "../src/shared/app";
import worker, { type Env } from "../src/worker/index";

describe("phone app updates", () => {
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
      page: `https://github.com/HarryTheDingle/debridspot/releases/tag/ios-v${release.version}`,
    });
    expect(release.version).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
