import { useCallback, useMemo, useState } from "react";
import type { CatalogBook, FreeSite } from "../shared/types";

export type Tab = "home" | "search" | "library" | "books";

export type Route =
  | { page: Tab | "albums" | "artists" | "liked" | "wishlist" | "saved" | "stats" | "settings" }
  | { page: "album" | "read" | "playlist" | "catalogue-artist" | "catalogue-album"; id: string }
  | { page: "catalogue-book"; book: CatalogBook }
  | { page: "artist"; name: string }
  | { page: "free-album"; site: FreeSite; id: string };

export interface Entry {
  key: number;
  route: Route;
}

export interface Nav {
  tab: Tab;
  stacks: Record<Tab, Entry[]>;
  go(route: Route): void;
  back(): void;
  /** Opens a tab, or returns to its first screen if it's already open. */
  show(tab: Tab): void;
}

let lastKey = 0;
const entry = (route: Route): Entry => ({ key: (lastKey += 1), route });
export const TABS: Tab[] = ["home", "search", "library", "books"];

/** Each tab keeps its own trail of screens. */
export function useNav(): Nav {
  const [tab, setTab] = useState<Tab>("home");
  const [stacks, setStacks] = useState(() => Object.fromEntries(TABS.map((page) => [page, [entry({ page })]])) as Record<Tab, Entry[]>);

  const go = useCallback(
    (route: Route) =>
      setStacks((now) => {
        const stack = now[tab];
        // Tapping twice shouldn't open the same screen twice.
        if (JSON.stringify(stack.at(-1)?.route) === JSON.stringify(route)) return now;
        return { ...now, [tab]: [...stack, entry(route)] };
      }),
    [tab],
  );
  const back = useCallback(
    () => setStacks((now) => (now[tab].length > 1 ? { ...now, [tab]: now[tab].slice(0, -1) } : now)),
    [tab],
  );
  const show = useCallback(
    (next: Tab) => {
      if (next !== tab) return setTab(next);
      setStacks((now) => ({ ...now, [tab]: now[tab].slice(0, 1) }));
    },
    [tab],
  );
  return useMemo(() => ({ tab, stacks, go, back, show }), [tab, stacks, go, back, show]);
}
