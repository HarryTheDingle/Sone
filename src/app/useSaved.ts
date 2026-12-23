import { useCallback, useEffect, useMemo, useState } from "react";
import type { Album, Track } from "../shared/types";
import { getWifiOnlyDownloads, isOnCellular } from "./audiobookPrefs";
import { listen, native, type SavedFile } from "./native";

export type SaveState = { kind: "none" } | { kind: "saving"; progress: number } | { kind: "saved" };

export interface Saved {
  /** Songs on this phone, by id. */
  files: Record<string, SavedFile>;
  stateOf(tracks: Track[]): SaveState;
  save(tracks: Track[]): void;
  cancel(tracks: Track[]): void;
  remove(ids: string[]): void;
}

/** Songs saved on the phone for listening without a connection. */
export function useSaved(say: (message: string) => void): Saved {
  const [files, setFiles] = useState<Record<string, SavedFile>>({});
  const [active, setActive] = useState<Record<string, number>>({});

  const refresh = useCallback(async () => {
    const now = await native.downloads();
    setFiles(now.files);
    setActive(now.active);
  }, []);

  useEffect(() => void refresh(), [refresh]);
  useEffect(() => listen(native.addListener("opened", () => void refresh())), [refresh]);
  useEffect(
    () =>
      listen(
        native.addListener("download", ({ id, progress, failed }) => {
          if (progress !== undefined) return setActive((now) => ({ ...now, [id]: progress }));
          if (failed) say("A song couldn't be saved. Check your connection and try again.");
          void refresh();
        }),
      ),
    [refresh, say],
  );

  return useMemo(
    () => ({
      files,
      stateOf(tracks) {
        const playable = tracks.filter((track) => track.playable);
        const done = playable.filter((track) => files[track.id]).length;
        if (playable.length > 0 && done === playable.length) return { kind: "saved" };
        const saving = playable.filter((track) => track.id in active);
        if (saving.length === 0) return { kind: "none" };
        return { kind: "saving", progress: (done + saving.reduce((sum, track) => sum + active[track.id]!, 0)) / playable.length };
      },
      save(tracks) {
        if (getWifiOnlyDownloads() && isOnCellular()) {
          say("Downloads are set to Wi-Fi only in Settings.");
          return;
        }
        const wanted = tracks.filter((track) => track.playable && !files[track.id]);
        setActive((now) => ({ ...now, ...Object.fromEntries(wanted.map((track) => [track.id, 0])) }));
        void native.download({ files: wanted.map(({ id, url, format }) => ({ id, path: url, format })) });
      },
      cancel(tracks) {
        void native.cancelDownloads({ ids: tracks.map((track) => track.id) }).then(refresh);
      },
      remove(ids) {
        void native.removeDownloads({ ids }).then(refresh);
      },
    }),
    [files, active, refresh],
  );
}

/** The copy of an album to play: the one saved on the phone if there is one, otherwise the best. */
export function bestVersion(album: Album, files: Record<string, SavedFile>): number {
  const saved = album.versions?.findIndex((version) => version.tracks.some((track) => files[track.id])) ?? -1;
  return Math.max(0, saved);
}

export function sizeOf(bytes: number): string {
  if (bytes < 1_000_000) return "0 MB";
  if (bytes < 1_000_000_000) return `${Math.round(bytes / 1_000_000)} MB`;
  return `${(bytes / 1_000_000_000).toFixed(1)} GB`;
}
