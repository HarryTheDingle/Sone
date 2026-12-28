import type { DownloadChange, Native, PlayerState, QueueItem, Repeat, SavedFile, Sleep } from "./native";

type Listener = (data: never) => void;

/** Stands in for the phone, so the app can be opened in a computer's browser while it's being worked on. */
export function browser(): Native {
  const listeners = new Map<string, Set<Listener>>();
  const emit = (event: string, data: unknown) => listeners.get(event)?.forEach((listener) => listener(data as never));

  const audio = new Audio();
  let items: QueueItem[] = [];
  let index = -1;
  let playId = 0;
  let rate = 1;
  let repeat: Repeat = "off";
  let sleep: Sleep | null = null;
  let error: string | null = null;
  const files: Record<string, SavedFile> = {};
  const active: Record<string, number> = {};
  const places: PlayerState["places"] = {};

  const state = (): PlayerState => ({
    key: items[index]?.key ?? -1,
    playId,
    playing: !audio.paused,
    loading: !audio.paused && audio.readyState < 3,
    time: audio.currentTime,
    duration: Number.isFinite(audio.duration) ? audio.duration : 0,
    rate,
    repeat,
    error,
    places,
    sleep,
    last: JSON.parse(localStorage.getItem("sone.last") ?? "null") as PlayerState["last"],
  });
  const changed = () => {
    const now = state();
    if (now.key >= 0) localStorage.setItem("sone.last", JSON.stringify({ key: now.key, time: now.time, duration: now.duration }));
    emit("player", now);
  };

  function load(next: number, time: number, play: boolean) {
    const item = items[next];
    if (!item) return;
    index = next;
    playId += 1;
    error = null;
    audio.src = item.path;
    audio.playbackRate = rate;
    audio.currentTime = time;
    if (play) void audio.play().catch(() => {});
    changed();
  }

  function advance() {
    if (repeat === "one") load(index, 0, true);
    else if (items[index + 1]) load(index + 1, 0, true);
    else if (repeat === "all") load(0, 0, true);
  }

  for (const event of ["play", "pause", "playing", "waiting", "canplay", "durationchange", "seeked"]) {
    audio.addEventListener(event, changed);
  }
  audio.addEventListener("timeupdate", () => {
    const item = items[index];
    if (item?.isBook && audio.currentTime > 2) {
      const { albumId, trackId } = item;
      places[albumId] = { albumId, trackId, time: audio.currentTime, duration: state().duration, updatedAt: Date.now() };
    }
    changed();
  });
  audio.addEventListener("ended", advance);
  audio.addEventListener("error", () => {
    error = `Couldn't play ${items[index]?.title}. Check your connection, then try again.`;
    changed();
  });

  return {
    info: async () => ({ version: "0.0.0", platform: "web", signedIn: true, server: location.origin }),
    async signIn(call) {
      if (!call?.email || !call?.password) return { signedIn: true };
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: call.email, password: call.password }),
      }).catch(() => null);
      if (!res) return { signedIn: false, error: "No connection" };
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      return res.ok ? { signedIn: true } : { signedIn: false, error: data?.error || "Sign-in failed." };
    },
    signOut: async () => {
      await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    },
    async request({ method, path, body }) {
      const response = await fetch(path, { method, body, headers: body ? { "Content-Type": "application/json" } : {} }).catch(() => {
        throw Object.assign(new Error("No connection"), { code: "OFFLINE" });
      });
      return { status: response.status, body: await response.text() };
    },
    async cover({ art }) {
      for (const url of art) {
        const found = await new Promise<boolean>((resolve) => {
          const image = new Image();
          image.onload = () => resolve(true);
          image.onerror = () => resolve(false);
          image.src = url;
        });
        if (found) return { url };
      }
      throw new Error("No cover");
    },
    async tint({ art }) {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.src = `${art[0]}?tint`;
      const context = document.createElement("canvas").getContext("2d")!;
      try {
        await image.decode();
        context.drawImage(image, 0, 0, 1, 1);
        const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
        return { color: `rgb(${red} ${green} ${blue})` };
      } catch {
        return { color: "" };
      }
    },
    open: async ({ url }) => void window.open(url, "_blank", "noreferrer"),
    install: async () => {},
    leave: async () => {},
    tap: async () => {},
    showOutputs: async () => {},
    read: async ({ key }) => ({ value: localStorage.getItem(`sone.${key}`) }),
    write: async ({ key, value }) => localStorage.setItem(`sone.${key}`, value),

    async setQueue(call) {
      items = call.items;
      load(call.index, call.time, call.play);
    },
    async setUpcoming(call) {
      const after = items.findIndex((item) => item.key === call.after);
      items = [...items.slice(0, after + 1), ...call.items];
    },
    jump: async ({ key }) => load(items.findIndex((item) => item.key === key), 0, true),
    next: async () => (items[index + 1] ? load(index + 1, 0, true) : repeat === "all" ? load(0, 0, true) : undefined),
    async previous() {
      if (audio.currentTime > 3 || index <= 0) audio.currentTime = 0;
      else load(index - 1, 0, true);
    },
    play: async () => void audio.play().catch(() => {}),
    pause: async () => audio.pause(),
    async stop() {
      audio.pause();
      items = [];
      index = -1;
      changed();
    },
    seek: async ({ time }) => void (audio.currentTime = time),
    async setRate(call) {
      rate = audio.playbackRate = call.rate;
      changed();
    },
    async setRepeat({ mode }) {
      repeat = mode;
      changed();
    },
    async setSleep({ minutes, atTime, atEnd }) {
      sleep = minutes ? { until: Date.now() + minutes * 60_000 } : atTime ? { atTime } : atEnd ? { atEnd } : null;
      changed();
    },
    state: async () => state(),

    async download(call) {
      for (const { id } of call.files) {
        active[id] = 0;
        const step = setInterval(() => {
          if (!(id in active)) return clearInterval(step);
          active[id]! += 0.2;
          if (active[id]! < 1) return emit("download", { id, progress: active[id] } satisfies DownloadChange);
          clearInterval(step);
          delete active[id];
          files[id] = { url: "", bytes: 24_000_000 };
          emit("download", { id, done: true } satisfies DownloadChange);
        }, 300);
      }
    },
    async cancelDownloads({ ids }) {
      for (const id of ids) delete active[id];
    },
    async removeDownloads({ ids }) {
      for (const id of ids) {
        delete active[id];
        delete files[id];
      }
    },
    downloads: async () => ({ files: { ...files }, active: { ...active } }),

    async addListener(event: string, listener: Listener) {
      const set = listeners.get(event) ?? new Set();
      listeners.set(event, set.add(listener));
      return { remove: async () => void set.delete(listener) };
    },
  };
}
