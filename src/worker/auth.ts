import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

export interface AuthEnv {
  /** For example https://yourteam.cloudflareaccess.com */
  ACCESS_TEAM_DOMAIN?: string;
  /** The Access application's audience tag. */
  ACCESS_AUD?: string;
  DEV_USER_EMAIL?: string;
}

export type AuthResult =
  | { ok: true; email: string }
  | { ok: false; status: 401 | 503; message: string };

const keySets = new Map<string, JWTVerifyGetKey>();

function keysFor(issuer: string): JWTVerifyGetKey {
  let keys = keySets.get(issuer);
  if (!keys) {
    keys = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
    keySets.set(issuer, keys);
  }
  return keys;
}

/**
 * Checks the Cloudflare Access token ourselves, because ctx.access isn't passed
 * to Workers that have static assets. Refuses everyone until Access is set up.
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
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) {
    return {
      ok: false,
      status: 503,
      message: "Sign-in isn't set up yet. Add ACCESS_TEAM_DOMAIN and ACCESS_AUD in Cloudflare.",
    };
  }

  const denied: AuthResult = { ok: false, status: 401, message: "Sign in to listen." };
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) return denied;

  const host = env.ACCESS_TEAM_DOMAIN.trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const issuer = `https://${host}`;
  try {
    const { payload } = await jwtVerify(token, keys ?? keysFor(issuer), {
      issuer,
      audience: env.ACCESS_AUD.trim(),
      algorithms: ["RS256"],
    });
    return typeof payload.email === "string" ? { ok: true, email: payload.email } : denied;
  } catch {
    return denied;
  }
}
