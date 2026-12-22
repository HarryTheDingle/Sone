import { useEffect, useState } from "react";

export type Route =
  | { page: "albums" }
  | { page: "artists" | "playlists" | "favourites" | "stats" | "queue" | "discover" }
  | { page: "discover-artist"; id: string }
  | { page: "playlist"; id: string }
  | { page: "album"; id: string }
  | { page: "artist"; name: string }
  | { page: "search"; query: string };

export const albumLink = (id: string) => `#album/${encodeURIComponent(id)}`;
export const artistLink = (name: string) => `#artist/${encodeURIComponent(name)}`;
export const playlistLink = (id: string) => `#playlist/${id}`;
export const searchLink = (query: string) => `#search/${encodeURIComponent(query)}`;
export const discoverArtistLink = (id: string) => `#discover/artist/${encodeURIComponent(id)}`;

export function useRoute(): Route {
  const [route, setRoute] = useState(read);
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
    // A mistyped address goes to the albums.
  }
  switch (page) {
    case "artists":
    case "playlists":
    case "favourites":
    case "stats":
    case "queue":
      return { page };
  }
  if (page === "discover") {
    if (rest[0] === "artist" && rest[1]) {
      try {
        return { page: "discover-artist", id: decodeURIComponent(rest.slice(1).join("/")) };
      } catch {
        return { page: "discover" };
      }
    }
    return { page: "discover" };
  }
  if (page === "playlist" && value) return { page: "playlist", id: value };
  if (page === "album" && value) return { page: "album", id: value };
  if (page === "artist" && value) return { page: "artist", name: value };
  if (page === "search" && value) return { page: "search", query: value };
  return { page: "albums" };
}
