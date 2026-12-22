import type { AlbumDetails } from "../shared/details";
import { findAlbum, type MusicBrainzEnv } from "./musicbrainz";
import type { LibraryStore } from "./store";

export interface AlbumsEnv extends MusicBrainzEnv {
  LIBRARY: DurableObjectNamespace<LibraryStore>;
}

export class BadRequest extends Error {}

export const store = (env: AlbumsEnv) => env.LIBRARY.getByName("household");

/** Looks an album up by the names it shows now, and saves the answer. */
export async function lookUp(env: AlbumsEnv, body: unknown): Promise<AlbumDetails> {
  const input = fields(body);
  const id = text(input.id, "id");
  const title = text(input.title, "title");
  const artist = text(input.artist, "artist");
  const match = await findAlbum(env, artist, title);

  // Someone may have edited the album during the lookup. Their names always win.
  const saved = await store(env).get(id);
  if (saved && !(saved.artPending && saved.title === title && saved.artist === artist)) return saved;
  const details: AlbumDetails = saved
    ? { ...saved, artUrl: match?.artUrl ?? null, artPending: false }
    : {
        kind: match ? "match" : "none",
        title,
        artist,
        year: null,
        artUrl: null,
        ...match,
        artPending: false,
        trackTitles: {},
      };
  await store(env).save(id, details);
  return details;
}

/** Saves someone's corrections. New names get a new artwork lookup. */
export async function saveEdit(env: AlbumsEnv, body: unknown): Promise<AlbumDetails> {
  const input = fields(body);
  const id = text(input.id, "id");
  const title = text(input.title, "title");
  const artist = input.artist === null ? null : text(input.artist, "artist");
  const year = input.year;
  if (year !== null && !(Number.isInteger(year) && Number(year) >= 1000 && Number(year) <= 9999)) {
    throw new BadRequest("The year needs four digits.");
  }
  const titles = Object.entries(fields(input.trackTitles));

  const saved = await store(env).get(id);
  const sameNames = saved !== null && saved.title === title && saved.artist === artist;
  const details: AlbumDetails = {
    kind: "edit",
    title,
    artist,
    year: year as number | null,
    artUrl: sameNames ? saved.artUrl : null,
    artPending: sameNames ? saved.artPending : artist !== null,
    trackTitles: Object.fromEntries(titles.map(([trackId, value]) => [trackId, text(value, "track title")])),
  };
  await store(env).save(id, details);
  return details;
}

function fields(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new BadRequest("Unexpected request.");
  return value as Record<string, unknown>;
}

function text(value: unknown, name: string): string {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed || trimmed.length > 500) throw new BadRequest(`The ${name} can't be empty or longer than 500 characters.`);
  return trimmed;
}
