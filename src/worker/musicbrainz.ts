export interface MusicBrainzEnv {
  /** Overridden by the demo server. */
  MUSICBRAINZ_URL?: string;
}

export interface Match {
  title: string;
  artist: string;
  year: number | null;
  artUrl: string;
}

interface ReleaseGroup {
  id: string;
  title: string;
  "primary-type"?: string;
  "first-release-date"?: string;
  "artist-credit"?: { name: string; joinphrase?: string; artist?: { name: string } }[];
}

/** MusicBrainz is unreachable or asked us to slow down. Worth trying again later. */
export class LookupUnavailable extends Error {}

const EDITION = /\s*[([][^)\]]*[)\]]\s*$/;

/**
 * Finds an album on MusicBrainz. Only accepts the same artist and title, because
 * wrong artwork is worse than none.
 */
export async function findAlbum(env: MusicBrainzEnv, artist: string, title: string): Promise<Match | null> {
  const plainTitle = title.replace(EDITION, "") || title;
  const url = new URL("/ws/2/release-group", env.MUSICBRAINZ_URL ?? "https://musicbrainz.org");
  url.searchParams.set("query", `artist:${quote(artist)} AND releasegroup:${quote(plainTitle)}`);
  url.searchParams.set("fmt", "json");
  url.searchParams.set("limit", "10");

  let groups: ReleaseGroup[];
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": "Debridspot/1.0", Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    groups = ((await response.json()) as { "release-groups"?: ReleaseGroup[] })["release-groups"] ?? [];
  } catch (error) {
    throw new LookupUnavailable(error instanceof Error ? error.message : "Unknown error");
  }

  const matches = groups.filter((group) => {
    const credits = group["artist-credit"] ?? [];
    const names = [creditName(group), ...credits.map((c) => c.name), ...credits.map((c) => c.artist?.name ?? "")];
    return same(group.title, plainTitle) && names.some((name) => same(name, artist));
  });
  const best = matches.find((group) => group["primary-type"] === "Album") ?? matches[0];
  if (!best) return null;

  const year = Number(best["first-release-date"]?.slice(0, 4));
  return {
    // Keeps "(Deluxe Edition)" and the like, which MusicBrainz leaves out.
    title: best.title + title.slice(plainTitle.length),
    artist: creditName(best),
    year: year || null,
    artUrl: `https://coverartarchive.org/release-group/${best.id}/front-500`,
  };
}

function creditName(group: ReleaseGroup): string {
  return (group["artist-credit"] ?? []).map((credit) => credit.name + (credit.joinphrase ?? "")).join("");
}

function quote(text: string): string {
  return `"${text.replace(/[\\"]/g, "\\$&")}"`;
}

function same(a: string, b: string): boolean {
  const plain = simplify(a);
  return plain !== "" && plain === simplify(b);
}

function simplify(text: string): string {
  return text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/^the\s+/, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
}
