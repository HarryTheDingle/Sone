import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "../src/worker/index";

const SITE = "https://sone.example";

function makeEnv(extra: Partial<Env> = {}): Env {
  return {
    ALLOWED_EMAILS: "alice@example.com, bob@example.com",
    STREMIO_API_URL: "https://stremio.test",
    ASSETS: { fetch: async () => new Response("<html>Sone</html>", { headers: { "Content-Type": "text/html" } }) },
    LIBRARY: {} as Env["LIBRARY"],
    LISTENERS: {} as Env["LISTENERS"],
    ...extra,
  };
}

describe("Lumen / Stremio authentication", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("serves web assets unauthenticated when ALLOWED_EMAILS is set, while protecting /api/*", async () => {
    const env = makeEnv();
    const page = await worker.fetch(new Request(`${SITE}/`), env);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("Sone");

    const api = await worker.fetch(new Request(`${SITE}/api/profile`), env);
    expect(api.status).toBe(401);
  });

  it("logs in an allowed Lumen email, sets session cookie, and authenticates API requests", async () => {
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/login")) {
        return new Response(JSON.stringify({ result: { authKey: "stremio-key-123", user: { email: "alice@example.com" } } }), {
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/getUser")) {
        return new Response(JSON.stringify({ result: { _id: "u1", email: "alice@example.com" } }), {
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("not found", { status: 404 });
    });

    const env = makeEnv();
    const loginRes = await worker.fetch(
      new Request(`${SITE}/api/auth/login`, {
        method: "POST",
        headers: { Origin: SITE, "Content-Type": "application/json" },
        body: JSON.stringify({ email: "alice@example.com", password: "secret" }),
      }),
      env,
    );
    expect(loginRes.status).toBe(200);
    expect(loginRes.headers.get("Set-Cookie")).toContain("sone_session=stremio-key-123");
    const body = (await loginRes.json()) as { token: string; email: string };
    expect(body.token).toBe("stremio-key-123");
    expect(body.email).toBe("alice@example.com");

    // Phone app Authorization: Stremio <token>
    const phoneProfile = await worker.fetch(
      new Request(`${SITE}/api/profile`, { headers: { Authorization: "Stremio stremio-key-123" } }),
      env,
    );
    expect(phoneProfile.status).toBe(200);
    expect((await phoneProfile.json()) as { email: string }).toMatchObject({ email: "alice@example.com" });

    // Web cookie sone_session=<token>
    const webProfile = await worker.fetch(
      new Request(`${SITE}/api/profile`, { headers: { Cookie: "sone_session=stremio-key-123" } }),
      env,
    );
    expect(webProfile.status).toBe(200);
  });

  it("rejects Lumen accounts that are not in ALLOWED_EMAILS", async () => {
    const env = makeEnv();
    const res = await worker.fetch(
      new Request(`${SITE}/api/auth/login`, {
        method: "POST",
        headers: { Origin: SITE, "Content-Type": "application/json" },
        body: JSON.stringify({ email: "stranger@example.com", password: "secret" }),
      }),
      env,
    );
    expect(res.status).toBe(403);
  });

  it("creates a Stremio QR link code and signs in once approved for an allowed email", async () => {
    let approved = false;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/v2/create")) {
        return new Response(JSON.stringify({ result: { code: "WXYZ", link: "https://link.stremio.com/WXYZ", qrcode: "https://qr.test/WXYZ.png" } }), {
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/v2/read")) {
        return new Response(
          JSON.stringify(approved ? { result: { confirmed: true, authKey: "qr-auth-key-999" } } : { result: { confirmed: false } }),
          { headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/api/getUser")) {
        return new Response(JSON.stringify({ result: { _id: "u2", email: "bob@example.com" } }), {
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("not found", { status: 404 });
    });

    const env = makeEnv({ STREMIO_LINK_URL: "https://link.test" });
    const createRes = await worker.fetch(
      new Request(`${SITE}/api/auth/qr/create`, { method: "POST", headers: { Origin: SITE } }),
      env,
    );
    expect(createRes.status).toBe(200);
    expect(await createRes.json()).toMatchObject({ code: "WXYZ", link: "https://link.stremio.com/WXYZ" });

    const pendingRes = await worker.fetch(
      new Request(`${SITE}/api/auth/qr/poll`, {
        method: "POST",
        headers: { Origin: SITE, "Content-Type": "application/json" },
        body: JSON.stringify({ code: "WXYZ" }),
      }),
      env,
    );
    expect(pendingRes.status).toBe(200);
    expect(await pendingRes.json()).toEqual({ status: "pending" });

    approved = true;
    const okRes = await worker.fetch(
      new Request(`${SITE}/api/auth/qr/poll`, {
        method: "POST",
        headers: { Origin: SITE, "Content-Type": "application/json" },
        body: JSON.stringify({ code: "WXYZ" }),
      }),
      env,
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("Set-Cookie")).toContain("sone_session=qr-auth-key-999");
    expect(await okRes.json()).toEqual({ status: "ok", token: "qr-auth-key-999", email: "bob@example.com" });
  });
});
