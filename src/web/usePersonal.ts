import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { BookProgress, Personal, Playlist } from "../shared/personal";
import type { CatalogAlbum } from "../shared/types";
import { api } from "./api";
import { getBookProgress as getLocalBookProgress, saveBookProgress as saveLocalBookProgress } from "./offline";
import { messageFrom, request } from "./useLibrary";
import type { Song } from "./useQueue";

export interface PersonalMusic {
  /** Null until loaded. */
  favourites: string[] | null;
  playlists: Playlist[] | null;
  wishlist: CatalogAlbum[] | null;
  bookProgress: Record<string, BookProgress>;
  error: string | null;
  reload(): void;
  getBookProgress(albumId: string): BookProgress | null;
  saveBookProgress(albumId: string, trackId: string, time: number, duration: number): void;
  toggleFavourite(song: Song): void;
  toggleWish(album: CatalogAlbum): void;
  addToPlaylist(playlist: Playlist, song: Song): Promise<void>;
  /** Resolves to null if it couldn't be saved. The person has been told why. */
  createPlaylist(name: string, trackIds: string[]): Promise<Playlist | null>;
  savePlaylist(playlist: Playlist): Promise<boolean>;
  deletePlaylist(playlist: Playlist): Promise<boolean>;
}

export function usePersonal(say: (message: string) => void): PersonalMusic {
  const [personal, setPersonal] = useState<Personal | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setPersonal(await request<Personal>("/api/me"));
      setError(null);
    } catch (cause) {
      setError(messageFrom(cause, "Couldn't load your favourites and playlists."));
    }
  }, []);

  // Coming back to the app picks up changes made on another device.
  useEffect(() => {
    void load();
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  const setFavourites = (change: (ids: string[]) => string[]) =>
    setPersonal((now) => now && { ...now, favourites: change(now.favourites) });
  const setPlaylists = (change: (playlists: Playlist[]) => Playlist[]) =>
    setPersonal((now) => now && { ...now, playlists: change(now.playlists) });
  const replacePlaylist = (saved: Playlist) => setPlaylists((all) => all.map((p) => (p.id === saved.id ? saved : p)));

  /** Runs a change, telling the person if it fails. */
  async function attempt<T>(change: () => Promise<T>): Promise<T | null> {
    try {
      return await change();
    } catch (cause) {
      say(messageFrom(cause, "Couldn't save that."));
      return null;
    }
  }

  const bookProgress = personal?.bookProgress ?? {};

  const getBookProgress = useCallback(
    (albumId: string): BookProgress | null => {
      const remote = bookProgress[albumId] ?? null;
      const local = getLocalBookProgress(albumId);
      if (remote && local) {
        return remote.updatedAt >= local.updatedAt
          ? remote
          : { albumId, trackId: local.trackId, time: local.time, duration: remote.duration, updatedAt: local.updatedAt };
      }
      if (remote) return remote;
      if (local) return { albumId, trackId: local.trackId, time: local.time, duration: 0, updatedAt: local.updatedAt };
      return null;
    },
    [bookProgress],
  );

  const saveBookProgress = useCallback((albumId: string, trackId: string, time: number, duration: number) => {
    saveLocalBookProgress(albumId, trackId, time);
    const updatedAt = Date.now();
    setPersonal((now) =>
      now
        ? {
            ...now,
            bookProgress: {
              ...(now.bookProgress ?? {}),
              [albumId]: { albumId, trackId, time, duration, updatedAt },
            },
          }
        : now,
    );
    void api("/api/me/progress", {
      method: "PUT",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ albumId, trackId, time, duration }),
    }).catch(() => {});
  }, []);

  return {
    favourites: personal?.favourites ?? null,
    playlists: personal?.playlists ?? null,
    wishlist: personal?.wishlist ?? null,
    bookProgress,
    error,
    reload: () => void load(),
    getBookProgress,
    saveBookProgress,
    async toggleFavourite({ track }) {
      const adding = !personal?.favourites.includes(track.id);
      const apply = (add: boolean) =>
        setFavourites((ids) => [...(add ? [track.id] : []), ...ids.filter((id) => id !== track.id)]);
      apply(adding);
      const saved = await attempt(async () => {
        await request(`/api/me/favourites/${track.id}`, adding ? "PUT" : "DELETE");
        return true;
      });
      if (!saved) apply(!adding);
    },
    async toggleWish(album) {
      const adding = !personal?.wishlist.some((wish) => wish.id === album.id);
      const apply = (add: boolean) =>
        setPersonal((now) => now && { ...now, wishlist: [...(add ? [album] : []), ...now.wishlist.filter((w) => w.id !== album.id)] });
      apply(adding);
      const saved = await attempt(async () => {
        await request(`/api/me/wishlist/${album.id}`, adding ? "PUT" : "DELETE", adding ? album : undefined);
        return true;
      });
      if (!saved) apply(!adding);
    },
    async addToPlaylist(playlist, { track }) {
      if (playlist.trackIds.includes(track.id)) return say(`${track.title} is already in ${playlist.name}.`);
      const saved = await attempt(() =>
        request<Playlist>(`/api/me/playlists/${playlist.id}/tracks`, "POST", { trackId: track.id }),
      );
      if (!saved) return;
      replacePlaylist(saved);
      say(`Added to ${saved.name}.`);
    },
    async createPlaylist(name, trackIds) {
      const created = await attempt(() => request<Playlist>("/api/me/playlists", "POST", { name, trackIds }));
      if (created) setPlaylists((all) => [created, ...all]);
      return created;
    },
    async savePlaylist({ id, name, trackIds }) {
      const saved = await attempt(() => request<Playlist>(`/api/me/playlists/${id}`, "PUT", { name, trackIds }));
      if (saved) replacePlaylist(saved);
      return saved !== null;
    },
    async deletePlaylist({ id }) {
      const deleted = await attempt(async () => {
        await request(`/api/me/playlists/${id}`, "DELETE");
        return true;
      });
      if (deleted) setPlaylists((all) => all.filter((p) => p.id !== id));
      return deleted !== null;
    },
  };
}

interface Shared {
  personal: PersonalMusic;
  openMenu(song: Song): void;
}

export const PersonalContext = createContext<Shared | null>(null);

export function useShared(): Shared {
  const shared = useContext(PersonalContext);
  if (!shared) throw new Error("PersonalContext is missing");
  return shared;
}
