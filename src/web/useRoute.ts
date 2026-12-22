import { useEffect, useState } from "react";
import type { FreeSite } from "../shared/types";

export type Route =
  | { page: "home" }
  | { page: "albums" }
  | { page: "artists" | "playlists" | "favourites" | "stats" | "queue" | "discover" | "wishlist" | "audiobooks" | "profile" }
  | { page: "free"; query: string }
  | { page: "free-album"; site: FreeSite; id: string }
  | { page: "discover-artist"; id: string }
  | { page: "discover-album"; id: string }
  | { page: "playlist"; id: string }
  | { page: "album"; id: string }
  | { page: "artist"; name: string }
  | { page: "search"; query: string };

export const albumLink = (id: string) => `#album/${encodeURIComponent(id)}`;
export const artistLink = (name: string) => `#artist/${encodeURIComponent(name)}`;
export const playlistLink = (id: string) => `#playlist/${id}`;
export const searchLink = (query: string) => `#search/${encodeURIComponent(query)}`;
export const discoverArtistLink = (id: string) => `#discover/artist/${encodeURIComponent(id)}`;
export const discoverAlbumLink = (id: string) => `#discover/album/${encodeURIComponent(id)}`;

export const freeSearchLink = (query: string) => `#free/search/${encodeURIComponent(query)}`;
export const freeAlbumLink = (site: FreeSite, id: string) => `#free/${site}/${encodeURIComponent(id)}`;

const SESSION_KEY = "debridspot.session";

function resetFreshStandaloneLaunch() {
  try {
    if (sessionStorage.getItem(SESSION_KEY)) return;
    sessionStorage.setItem(SESSION_KEY, "1");
    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      Boolean((navigator as { standalone?: boolean }).standalone);
    if (standalone && location.hash) {
      history.replaceState(null, "", `${location.pathname}${location.search}`);
    }
  } catch {
    // Ignore storage/history restrictions.
  }
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => {
    resetFreshStandaloneLaunch();
    return read();
  });
  useEffect(() => {
    const update = () => {
      setRoute(read());
      window.scrollTo(0, 0);
    };
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);
  return route;
}

function read(): Route {
  const [page, ...rest] = location.hash.slice(1).split("/");
  let value = "";
  try {
    value = decodeURIComponent(rest.join("/"));
  } catch {
    // A mistyped address goes home.
  }
  switch (page) {
    case "albums":
    case "audiobooks":
    case "artists":
    case "playlists":
    case "favourites":
    case "stats":
    case "queue":
    case "wishlist":
    case "profile":
      return { page };
  }
  if (page === "free") {
    const [, kind, rest] = value.match(/^(\w+)\/(.+)$/) ?? [];
    if ((kind === "archive" || kind === "jamendo") && rest) return { page: "free-album", site: kind, id: rest };
    return { page: "free", query: kind === "search" && rest ? rest : "" };
  }
  if (page === "discover") {
    if (rest[0] === "artist" && rest[1]) {
      try {
        return { page: "discover-artist", id: decodeURIComponent(rest.slice(1).join("/")) };
      } catch {
        return { page: "discover" };
      }
    }
    if (rest[0] === "album" && rest[1]) {
      try {
        return { page: "discover-album", id: decodeURIComponent(rest.slice(1).join("/")) };
      } catch {
        return { page: "discover" };
      }
    }
    return { page: "discover" };
  }
  if (page === "playlist" && value) return { page, id: value };
  if (page === "album" && value) return { page, id: value };
  if (page === "artist" && value) return { page, name: value };
  if (page === "search" && value) return { page, query: value };
  return { page: "home" };
}
