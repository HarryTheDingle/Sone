/** The newest version of the phone app. */
export interface AppRelease {
  version: string;
  /** What's new, in a sentence or two. */
  notes: string;
  /** Where to get it. */
  page: string;
  /** Where the Android app can fetch it from, if the website has been set up for that. */
  apk?: string;
}

/** Compares versions number by number, so 1.10.0 is newer than 1.9.0. */
export function isNewer(latest: string, installed: string): boolean {
  const [a, b] = [latest, installed].map((version) => version.split(".").map(Number)) as [number[], number[]];
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return false;
}
