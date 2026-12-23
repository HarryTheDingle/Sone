import release from "../app/release.json";
import type { AppRelease } from "../shared/app";

const RELEASES = "https://github.com/HarryTheDingle/debridspot/releases";
const TAG = `v${release.version}`;

/** The newest version of the phone app. GitHub publishes it a few minutes after the website starts offering it. */
export const LATEST_APP: AppRelease = { ...release, page: `${RELEASES}/tag/${TAG}`, apk: "/api/app/android" };
export const ANDROID_APP = `${RELEASES}/download/${TAG}/Sone.apk`;
