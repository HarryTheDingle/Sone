import { useEffect, useRef } from "react";
import { buildMediaMetadata } from "../shared/media";
import type { Player } from "./usePlayer";

const DEFAULT_TITLE = "DebridSpot";

/** Publishes track info, artwork, playback state, and transport controls via the Media Session API. */
export function useMediaSession(player: Player) {
  const latest = useRef(player);
  latest.current = player;

  const { album, track, playing, time, duration, playbackRate } = player;
  const hasNext = player.upcoming.length > 0;
  const artKey = album?.artUrls.join("|") ?? "";

  // Track metadata & artwork for Bluetooth AVRCP / CarPlay / Android Auto / lock screen
  useEffect(() => {
    if (!album || !track) {
      document.title = DEFAULT_TITLE;
      if ("mediaSession" in navigator) {
        navigator.mediaSession.metadata = null;
      }
      return;
    }

    document.title = `${track.title} · ${album.artist ?? album.title} — ${DEFAULT_TITLE}`;

    if ("mediaSession" in navigator && typeof MediaMetadata !== "undefined") {
      navigator.mediaSession.metadata = new MediaMetadata(buildMediaMetadata(album, track, location.href));
    }
  }, [album?.id, album?.title, album?.artist, track?.id, track?.title, artKey]);

  // Playback state
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    navigator.mediaSession.playbackState = !track ? "none" : playing ? "playing" : "paused";
  }, [track, playing]);

  // Scrubbing / elapsed time on car display & lock screen
  useEffect(() => {
    if (!("mediaSession" in navigator) || typeof navigator.mediaSession.setPositionState !== "function") return;
    if (!track || !Number.isFinite(duration) || duration <= 0 || !Number.isFinite(time)) return;
    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: playbackRate > 0 ? playbackRate : 1,
        position: Math.max(0, Math.min(duration, time)),
      });
    } catch {
      // Some browsers reject position updates during transient loads.
    }
  }, [track?.id, time, duration, playbackRate]);

  // Bluetooth / steering wheel / headset / lock screen buttons
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const session = navigator.mediaSession;
    const set = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        session.setActionHandler(action, handler);
      } catch {
        // Ignore actions not supported by the current browser.
      }
    };

    if (!track) {
      for (const action of [
        "play",
        "pause",
        "stop",
        "previoustrack",
        "nexttrack",
        "seekbackward",
        "seekforward",
        "seekto",
      ] as MediaSessionAction[]) {
        set(action, null);
      }
      return;
    }

    set("play", () => latest.current.resume());
    set("pause", () => latest.current.pause());
    set("stop", () => {
      latest.current.pause();
      latest.current.seek(0);
    });
    set("previoustrack", () => latest.current.previous());
    set("nexttrack", hasNext ? () => latest.current.next() : null);
    set("seekbackward", (details) => {
      const p = latest.current;
      const offset = details.seekOffset ?? (p.album?.kind === "audiobook" ? 15 : 10);
      p.seek(Math.max(0, p.time - offset));
    });
    set("seekforward", (details) => {
      const p = latest.current;
      const offset = details.seekOffset ?? (p.album?.kind === "audiobook" ? 30 : 10);
      const max = p.duration > 0 ? p.duration : p.time + offset;
      p.seek(Math.min(max, p.time + offset));
    });
    set("seekto", (details) => {
      if (typeof details.seekTime !== "number" || !Number.isFinite(details.seekTime)) return;
      const p = latest.current;
      const max = p.duration > 0 ? p.duration : details.seekTime;
      p.seek(Math.max(0, Math.min(max, details.seekTime)));
    });
  }, [Boolean(track), hasNext]);
}
