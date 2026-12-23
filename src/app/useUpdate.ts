import { useCallback, useEffect, useState } from "react";
import { isNewer, type AppRelease } from "../shared/app";
import { request } from "../web/useLibrary";
import { listen, native } from "./native";

export interface Update {
  /** The version on this phone. */
  version: string;
  /** Set when there's a newer version to install. */
  release: AppRelease | null;
  /** Whether it's being fetched. */
  getting: boolean;
  get(): Promise<void>;
  check(): Promise<AppRelease | null>;
}

const EVERY = 6 * 60 * 60 * 1000;
let checkedAt = 0;

/** Asks the website whether there's a newer version of the app. */
export function useUpdate(say: (message: string) => void): Update {
  const [version, setVersion] = useState("");
  const [release, setRelease] = useState<AppRelease | null>(null);

  const [getting, setGetting] = useState(false);

  const get = useCallback(async () => {
    if (!release) return;
    const { platform } = await native.info();
    if (platform !== "android" || !release.apk) return native.open({ url: release.page });
    setGetting(true);
    await native.install({ path: release.apk }).catch(() => say("Couldn't fetch the new version. Try again in a few minutes."));
    setGetting(false);
  }, [release, say]);

  const check = useCallback(async () => {
    checkedAt = Date.now();
    const [info, latest] = await Promise.all([native.info(), request<AppRelease>("/api/app")]);
    setVersion(info.version);
    const newer = isNewer(latest.version, info.version) ? latest : null;
    setRelease(newer);
    return newer;
  }, []);

  useEffect(() => {
    void native.info().then((info) => setVersion(info.version));
    const now = () => void check().catch(() => {});
    now();
    return listen(native.addListener("opened", () => Date.now() - checkedAt > EVERY && now()));
  }, [check]);

  return { version, release, getting, get, check };
}
