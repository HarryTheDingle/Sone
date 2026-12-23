import { setTransport } from "../web/api";
import { native } from "./native";

/** Answers kept on the phone, so the app opens straight away and works without a connection. */
const KEPT: Record<string, string> = {
  "/api/library": "library",
  "/api/library?scope=all": "library-all",
  "/api/me": "me",
  "/api/profile": "profile",
};

const ready = new Map<string, string>();
const given = new Set<string>();

/** Sends the pages' requests through the phone, which adds the person's sign-in. */
export async function connect() {
  for (const [path, key] of Object.entries(KEPT)) {
    const { value } = await native.read({ key });
    if (value) ready.set(path, value);
  }
  setTransport({ send, advice: "Check your connection and try again." });
}

/** Whether there's anything to show before the website has answered. */
export const hasKept = () => ready.size > 0;

/** Whether a page was given the kept answer, and so should ask again. Only says so once. */
export const wasKept = (path: string) => given.delete(path);

/** Clears what's kept, so nothing is left for the next person who signs in. */
export async function forget() {
  ready.clear();
  for (const key of Object.values(KEPT)) await native.write({ key, value: "" });
}

async function send(url: string, init?: RequestInit): Promise<Response> {
  const method = init?.method ?? "GET";
  // A forced refresh is kept as the ordinary library.
  const path = url.replace("fresh=1&", "").replace("?fresh=1", "");
  const key = method === "GET" ? KEPT[path] : undefined;

  // The first time a page asks, it gets the kept answer. The app then asks again for the latest.
  const kept = key && url === path ? ready.get(path) : undefined;
  if (kept) {
    ready.delete(path);
    given.add(path);
    return new Response(kept);
  }

  const { status, body } = await native.request({ method, path: url, ...(typeof init?.body === "string" && { body: init.body }) });
  if (key && status === 200) void native.write({ key, value: body });
  return new Response(status === 204 ? null : body, { status });
}
