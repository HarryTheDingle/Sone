import { useEffect, useState } from "react";

export type Route =
  | { page: "albums" }
  | { page: "artists" | "playlists" | "favourites" | "stats" | "queue" }
  | { page: "playlist"; id: string }
  | { page: "album"; id: string }
  | { page: "artist"; name: string }
  | { page: "search"; query: string };

export const albumLink = (id: string) => `#album/${encodeURIComponent(id)}`;
export const artistLink = (name: string) => `#artist/${encodeURIComponent(name)}`;
export const playlistLink = (id: string) => `#playlist/${id}`;
export const searchLink = (query: string) => `#search/${encodeURIComponent(query)}`;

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
  if (page === "playlist" && value) return { page, id: value };
  if (page === "album" && value) return { page, id: value };
  if (page === "artist" && value) return { page, name: value };
  if (page === "search" && value) return { page, query: value };
  return { page: "albums" };
}
