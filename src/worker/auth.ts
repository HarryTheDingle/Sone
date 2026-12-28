import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

export interface AuthEnv {
  /** Comma- or space-separated Lumen/Stremio emails allowed to sign into this Sone server. */
  ALLOWED_EMAILS?: string;
  /** Overridden in tests if needed. Defaults to https://api.strem.io */
  STREMIO_API_URL?: string;
  /** Overridden in tests if needed. Defaults to https://link.stremio.com */
  STREMIO_LINK_URL?: string;
  /** Optional Cloudflare Access fallback: e.g. https://yourteam.cloudflareaccess.com */
  ACCESS_TEAM_DOMAIN?: string;
  /** Optional Cloudflare Access application audience tag. */
  ACCESS_AUD?: string;
  DEV_USER_EMAIL?: string;
}

export type AuthResult =
  | { ok: true; email: string }
  | { ok: false; status: 401 | 403 | 503; message: string };

export type LoginResult =
  | { ok: true; token: string; email: string }
  | { ok: false; status: 400 | 401 | 403 | 503; message: string };

export type QrCreateResult =
  | { ok: true; code: string; link: string; qrcode: string }
  | { ok: false; status: 503; message: string };

export type QrPollResult =
  | { ok: true; status: "pending" }
  | { ok: true; status: "ok"; token: string; email: string }
  | { ok: false; status: 400 | 401 | 403 | 503; message: string };

export const SESSION_COOKIE = "sone_session";

const keySets = new Map<string, JWTVerifyGetKey>();
// Maps sha256(authKey) -> { email, until } for 10 minutes so Stremio isn't queried on every request.
const stremioCache = new Map<string, { email: string; until: number }>();

function keysFor(issuer: string): JWTVerifyGetKey {
  let keys = keySets.get(issuer);
  if (!keys) {
    keys = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
    keySets.set(issuer, keys);
  }
  return keys;
}

export function parseAllowedEmails(env: AuthEnv): Set<string> | null {
  const raw = env.ALLOWED_EMAILS?.trim();
  if (!raw) return null;
  const list = raw
    .split(/[\s,;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return list.length > 0 ? new Set(list) : null;
}

/** The first email listed in ALLOWED_EMAILS (owns pre-existing unclaimed TorBox items). */
export function primaryAllowedEmail(env: AuthEnv): string | null {
  const raw = env.ALLOWED_EMAILS?.trim();
  if (!raw) return null;
  const first = raw
    .split(/[\s,;]+/)
    .map((e) => e.trim().toLowerCase())
    .find(Boolean);
  return first ?? null;
}

export function isLumenAuthEnabled(env: AuthEnv): boolean {
  return parseAllowedEmails(env) !== null;
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function readCookie(request: Request, name: string): string | null {
  const raw = request.headers.get("Cookie");
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      const value = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }
  return null;
}

function extractStremioKey(request: Request): string | null {
  const auth = request.headers.get("Authorization") ?? "";
  if (auth.startsWith("Stremio ")) {
    const key = auth.slice(8).trim();
    if (key && key.length <= 256) return key;
  }
  const cookie = readCookie(request, SESSION_COOKIE);
  if (cookie && cookie.length <= 256) return cookie;
  return null;
}

async function verifyStremioKey(key: string, env: AuthEnv): Promise<string | null> {
  const hash = await sha256(key);
  const hit = stremioCache.get(hash);
  if (hit && hit.until > Date.now()) return hit.email;

  const base = (env.STREMIO_API_URL ?? "https://api.strem.io").replace(/\/+$/, "");
  const res = await fetch(`${base}/api/getUser`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "GetUser", authKey: key }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`Stremio HTTP ${res.status}`);
  const data = (await res.json()) as { result?: { email?: unknown } | null };
  const email = typeof data?.result?.email === "string" ? data.result.email.trim().toLowerCase() : null;
  if (!email) return null;

  if (stremioCache.size > 5000) stremioCache.clear();
  stremioCache.set(hash, { email, until: Date.now() + 10 * 60 * 1000 });
  return email;
}

/** Signs in with a Lumen / Stremio email + password and checks it against ALLOWED_EMAILS. */
export async function loginWithStremio(
  emailInput: string,
  password: string,
  env: AuthEnv,
): Promise<LoginResult> {
  const allowed = parseAllowedEmails(env);
  if (!allowed) {
    return {
      ok: false,
      status: 503,
      message: "Lumen sign-in isn't enabled yet. Add ALLOWED_EMAILS in Cloudflare.",
    };
  }
  const email = emailInput.trim().toLowerCase();
  if (!email || !password) {
    return { ok: false, status: 400, message: "Enter your Lumen email and password." };
  }
  if (!allowed.has(email)) {
    return { ok: false, status: 403, message: "This Lumen account isn't allowed on this Sone server." };
  }

  const base = (env.STREMIO_API_URL ?? "https://api.strem.io").replace(/\/+$/, "");
  let data: { result?: { authKey?: unknown; user?: { email?: unknown } } | null; error?: { message?: unknown } };
  try {
    const res = await fetch(`${base}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "Login", email, password, facebook: false }),
      signal: AbortSignal.timeout(10_000),
    });
    data = (await res.json()) as typeof data;
  } catch {
    return { ok: false, status: 503, message: "Couldn't reach Lumen sign-in right now. Try again in a minute." };
  }

  const token = typeof data?.result?.authKey === "string" ? data.result.authKey.trim() : "";
  const verifiedEmail =
    typeof data?.result?.user?.email === "string" ? data.result.user.email.trim().toLowerCase() : email;

  if (!token) {
    const msg = typeof data?.error?.message === "string" && data.error.message.trim()
      ? data.error.message.trim()
      : "Incorrect Lumen email or password.";
    return { ok: false, status: 401, message: msg };
  }
  if (!allowed.has(verifiedEmail)) {
    return { ok: false, status: 403, message: "This Lumen account isn't allowed on this Sone server." };
  }

  const hash = await sha256(token);
  if (stremioCache.size > 5000) stremioCache.clear();
  stremioCache.set(hash, { email: verifiedEmail, until: Date.now() + 10 * 60 * 1000 });
  return { ok: true, token, email: verifiedEmail };
}

/** Creates a Stremio QR / 4-character link code via link.stremio.com. */
export async function createStremioLink(env: AuthEnv): Promise<QrCreateResult> {
  if (!parseAllowedEmails(env)) {
    return { ok: false, status: 503, message: "Lumen sign-in isn't enabled yet. Add ALLOWED_EMAILS in Cloudflare." };
  }
  const base = (env.STREMIO_LINK_URL ?? "https://link.stremio.com").replace(/\/+$/, "");
  try {
    const res = await fetch(`${base}/api/v2/create?type=Create`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return { ok: false, status: 503, message: "Couldn't create a Stremio QR code right now." };
    const data = (await res.json()) as { result?: { code?: unknown; link?: unknown; qrcode?: unknown } | null };
    const code = typeof data?.result?.code === "string" ? data.result.code.trim() : "";
    if (!code) return { ok: false, status: 503, message: "Stremio didn't return a pairing code." };
    const link = typeof data?.result?.link === "string" && data.result.link.trim()
      ? data.result.link.trim()
      : `https://link.stremio.com/${encodeURIComponent(code)}`;
    const qrcode = typeof data?.result?.qrcode === "string" && data.result.qrcode.trim()
      ? data.result.qrcode.trim()
      : `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=12&data=${encodeURIComponent(link)}`;
    return { ok: true, code, link, qrcode };
  } catch {
    return { ok: false, status: 503, message: "Couldn't reach Stremio link service right now." };
  }
}

/** Polls a Stremio link code and verifies the resulting authKey against ALLOWED_EMAILS. */
export async function pollStremioLink(codeInput: string, env: AuthEnv): Promise<QrPollResult> {
  const allowed = parseAllowedEmails(env);
  if (!allowed) {
    return { ok: false, status: 503, message: "Lumen sign-in isn't enabled yet. Add ALLOWED_EMAILS in Cloudflare." };
  }
  const code = codeInput.trim();
  if (!code || code.length > 32) {
    return { ok: false, status: 400, message: "Missing pairing code." };
  }
  const base = (env.STREMIO_LINK_URL ?? "https://link.stremio.com").replace(/\/+$/, "");
  let data: { result?: { confirmed?: unknown; authKey?: unknown } | null; error?: { code?: unknown; message?: unknown } };
  try {
    const res = await fetch(`${base}/api/v2/read?type=Read&code=${encodeURIComponent(code)}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    data = (await res.json()) as typeof data;
  } catch {
    return { ok: false, status: 503, message: "Couldn't check Stremio pairing status." };
  }

  const token = typeof data?.result?.authKey === "string" ? data.result.authKey.trim() : "";
  if (!token) {
    return { ok: true, status: "pending" };
  }

  let email: string | null;
  try {
    email = await verifyStremioKey(token, env);
  } catch {
    return { ok: false, status: 503, message: "Couldn't verify your Stremio account right now." };
  }
  if (!email) {
    return { ok: false, status: 401, message: "Stremio didn't return an email for this account." };
  }
  if (!allowed.has(email)) {
    return { ok: false, status: 403, message: "This Lumen account isn't allowed on this Sone server." };
  }
  return { ok: true, status: "ok", token, email };
}

/**
 * Authenticates requests via Lumen/Stremio session (Authorization: Stremio <key> or sone_session cookie)
 * or Cloudflare Access JWT when configured.
 */
export async function authenticate(
  request: Request,
  env: AuthEnv,
  keys?: JWTVerifyGetKey,
): Promise<AuthResult> {
  const { hostname } = new URL(request.url);
  if (env.DEV_USER_EMAIL && (hostname === "localhost" || hostname === "127.0.0.1")) {
    return { ok: true, email: env.DEV_USER_EMAIL };
  }

  const allowed = parseAllowedEmails(env);
  const hasAccess = Boolean(env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD);
  if (!allowed && !hasAccess) {
    return {
      ok: false,
      status: 503,
      message: "Sign-in isn't set up yet. Add ALLOWED_EMAILS (or ACCESS_TEAM_DOMAIN and ACCESS_AUD) in Cloudflare.",
    };
  }

  // 1. Lumen / Stremio session key (Authorization header or web cookie)
  if (allowed) {
    const stremioKey = extractStremioKey(request);
    if (stremioKey) {
      try {
        const email = await verifyStremioKey(stremioKey, env);
        if (!email) return { ok: false, status: 401, message: "Your Lumen session expired. Sign in again." };
        if (!allowed.has(email)) {
          return { ok: false, status: 403, message: "This Lumen account isn't allowed on this Sone server." };
        }
        return { ok: true, email };
      } catch {
        return { ok: false, status: 503, message: "Couldn't verify your Lumen session right now." };
      }
    }
  }

  // 2. Optional Cloudflare Access JWT fallback
  const denied: AuthResult = {
    ok: false,
    status: 401,
    message: allowed ? "Sign in with your Lumen account." : "Sign in to listen.",
  };
  if (!hasAccess) return denied;

  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) return denied;

  const host = env.ACCESS_TEAM_DOMAIN!.trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const issuer = `https://${host}`;
  try {
    const { payload } = await jwtVerify(token, keys ?? keysFor(issuer), {
      issuer,
      audience: env.ACCESS_AUD!.trim(),
      algorithms: ["RS256"],
    });
    if (typeof payload.email !== "string") return denied;
    const email = payload.email.trim().toLowerCase();
    if (allowed && !allowed.has(email)) {
      return { ok: false, status: 403, message: "This account isn't allowed on this Sone server." };
    }
    return { ok: true, email };
  } catch {
    return denied;
  }
}
