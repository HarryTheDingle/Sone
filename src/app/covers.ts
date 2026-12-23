import { useEffect, useState, type RefObject } from "react";
import type { Album } from "../shared/types";
import { native, showable } from "./native";

export type Covered = Pick<Album, "title" | "artist" | "artUrls">;

/** Asks for covers at a size that's sharp on a phone. */
export const artOf = (album: Covered): string[] =>
  album.artUrls.filter(Boolean).map((url) => url.replace(/^(https:\/\/coverartarchive\.org\/.*\/front)-250$/, "$1-500"));

const found = new Map<string, string | null>();
const tints = new Map<string, string>();

/**
 * The album's cover, once it's been on screen. Undefined while it's being fetched,
 * and null when there isn't one.
 */
export function useCover(album: Covered, element: RefObject<Element | null>): string | null | undefined {
  const art = artOf(album);
  const key = art.join(" ");
  const [, redraw] = useState(0);
  const cover = key ? found.get(key) : null;

  useEffect(() => {
    if (!key || found.get(key) || !element.current) return;
    let stopped = false;
    const watcher = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        watcher.disconnect();
        void native.cover({ art: key.split(" ") }).then(
          ({ url }) => found.set(key, showable(url)),
          () => found.set(key, null),
        ).then(() => !stopped && redraw((n) => n + 1));
      },
      { rootMargin: "300px" },
    );
    watcher.observe(element.current);
    return () => {
      stopped = true;
      watcher.disconnect();
    };
  }, [key, element]);

  return cover;
}

/** The colour that lights an album's page. Empty until it's known, or when the cover is grey. */
export function useTint(album: Covered | null): string {
  const key = album ? artOf(album).join(" ") : "";
  const [tint, setTint] = useState(() => tints.get(key) ?? "");
  useEffect(() => {
    let stale = false;
    setTint(tints.get(key) ?? "");
    if (!key || tints.has(key)) return;
    void native.tint({ art: key.split(" ") }).then(({ color }) => {
      if (color) tints.set(key, color);
      if (!stale) setTint(color);
    }, () => {});
    return () => {
      stale = true;
    };
  }, [key]);
  if (tint) return tint;
  return album && !key ? `hsl(${hueOf(album)} 75% 68%)` : "";
}

/** Albums without a cover get their own colour, made from their name. */
export function hueOf(album: Covered): number {
  let value = 2166136261;
  for (const char of `${album.artist}${album.title}`) value = Math.imul(value ^ char.codePointAt(0)!, 16777619);
  return (value >>> 0) % 360;
}
