import { useCallback, useEffect, useState } from "react";
import { isNewer, type AppRelease } from "../shared/app";
import { request } from "../web/useLibrary";
import { listen, native } from "./native";

export interface Update {
  /** The version on this phone. */
  version: string;
  /** Set when there's a newer version to install. */
  release: AppRelease | null;
  check(): Promise<AppRelease | null>;
}

const EVERY = 6 * 60 * 60 * 1000;
let checkedAt = 0;

/** Asks the website whether there's a newer version of the app. */
export function useUpdate(): Update {
  const [version, setVersion] = useState("");
  const [release, setRelease] = useState<AppRelease | null>(null);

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

  return { version, release, check };
}
