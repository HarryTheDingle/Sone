import type { AlbumDetails } from "../shared/details";
import { findAudiobook, isSameBook } from "./audiobooks";
import { BadRequest, fields, text } from "./input";
import { findAlbum, type MusicBrainzEnv } from "./musicbrainz";
import type { LibraryStore } from "./store";

export interface AlbumsEnv extends MusicBrainzEnv {
  LIBRARY: DurableObjectNamespace<LibraryStore>;
}

export const store = (env: AlbumsEnv) => env.LIBRARY.getByName("household");
export const profileStore = (env: AlbumsEnv, email: string) => env.LIBRARY.getByName(`profile:${email.toLowerCase()}`);

/** Looks an album or audiobook up by the names it shows now, and saves the answer. */
export async function lookUp(env: AlbumsEnv, input: Record<string, unknown>): Promise<AlbumDetails> {
  const id = text(input.id, "id");
  const title = text(input.title, "title");
  const isAudiobook = input.mediaKind === "audiobook";
  const artist = input.artist === null || input.artist === undefined ? (isAudiobook ? null : text(input.artist, "artist")) : text(input.artist, "artist");

  const match = isAudiobook ? await findAudiobook(title, artist) : await findAlbum(env, artist ?? "", title);

  // Someone may have edited the album during the lookup. Their names always win.
  const saved = await store(env).get(id);
  const staleBookMatch = saved?.kind === "match" && isAudiobook && !isSameBook(title, saved.title);
  if (saved && !staleBookMatch && !(saved.artPending && saved.title === title && saved.artist === artist)) return saved;
  const details: AlbumDetails =
    saved && !staleBookMatch
      ? { ...saved, artUrl: match?.artUrl ?? null, artPending: false }
      : {
          kind: match ? "match" : "none",
          title: match?.title ?? title,
          artist: match ? match.artist : artist,
          year: match?.year ?? null,
          artUrl: match?.artUrl ?? null,
          artPending: false,
          trackTitles: {},
          ...(isAudiobook ? { mediaKind: "audiobook" as const } : {}),
        };
  await store(env).save(id, details);
  return details;
}

/** Saves someone's corrections. New names get a new artwork lookup. */
export async function saveEdit(env: AlbumsEnv, input: Record<string, unknown>): Promise<AlbumDetails> {
  const id = text(input.id, "id");
  const title = text(input.title, "title");
  const artist = input.artist === null ? null : text(input.artist, "artist");
  const year = input.year;
  if (year !== null && !(Number.isInteger(year) && Number(year) >= 1000 && Number(year) <= 9999)) {
    throw new BadRequest("The year needs four digits.");
  }
  const titles = Object.entries(fields(input.trackTitles));
  const rawMediaKind = input.mediaKind;
  if (rawMediaKind !== undefined && rawMediaKind !== "music" && rawMediaKind !== "audiobook") {
    throw new BadRequest("Invalid type.");
  }

  const saved = await store(env).get(id);
  const sameNames = saved !== null && saved.title === title && saved.artist === artist;
  const mediaKind = rawMediaKind ?? saved?.mediaKind;
  const switchedToBook = rawMediaKind === "audiobook" && saved?.mediaKind !== "audiobook";
  const details: AlbumDetails = {
    kind: "edit",
    title,
    artist,
    year: year as number | null,
    artUrl: sameNames && !switchedToBook ? saved.artUrl : null,
    artPending: switchedToBook ? true : sameNames ? saved.artPending : mediaKind === "audiobook" || artist !== null,
    trackTitles: Object.fromEntries(titles.map(([trackId, value]) => [trackId, text(value, "track title")])),
    ...(mediaKind ? { mediaKind } : {}),
  };
  await store(env).save(id, details);
  return details;
}
