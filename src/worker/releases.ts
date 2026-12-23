import release from "../app/release.json";
import type { AppRelease } from "../shared/app";

export interface ReleaseEnv {
  /** Lets the Android app fetch its own updates, as the repository they're published in is private. */
  GITHUB_TOKEN?: string;
}

const REPO = "HarryTheDingle/debridspot";
const TAG = `v${release.version}`;

/** The newest version of the phone app. */
export function latestApp(env: ReleaseEnv): AppRelease {
  return {
    ...release,
    page: `https://github.com/${REPO}/releases/tag/${TAG}`,
    ...(env.GITHUB_TOKEN && { apk: "/api/app/android" }),
  };
}

/** Finds a short-lived link to the newest Android app. It's null until GitHub has finished building it. */
export async function androidApp(env: ReleaseEnv): Promise<string | null> {
  if (!env.GITHUB_TOKEN) return null;
  const ask = (path: string, accept: string) =>
    fetch(`https://api.github.com/repos/${REPO}/releases/${path}`, {
      headers: { Accept: accept, Authorization: `Bearer ${env.GITHUB_TOKEN}`, "User-Agent": "sone" },
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
  const found = await ask(`tags/${TAG}`, "application/vnd.github+json");
  if (!found.ok) return null;
  const { assets } = (await found.json()) as { assets: { id: number; name: string }[] };
  const file = assets.find((asset) => asset.name === "Sone.apk");
  return file ? (await ask(`assets/${file.id}`, "application/octet-stream")).headers.get("Location") : null;
}
