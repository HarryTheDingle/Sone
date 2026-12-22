import type { Playlist } from "../shared/personal";
import type { CatalogAlbum } from "../shared/types";
import { BadRequest, readBody, text } from "./input";
import type { ListenerStore } from "./listener-store";
import { coverUrl } from "./musicbrainz";

export interface ListenerEnv {
  LISTENERS: DurableObjectNamespace<ListenerStore>;
}

const ROUTE = /^\/api\/me(?:\/(favourites|playlists|plays|stats|wishlist|progress)(?:\/([\w.-]+)(\/tracks)?)?)?$/;
const TRACK_ID = /^(?:(?:torrents|webdl|usenet)-\d+-\d+|(?:archive|jamendo)-[\w.-]{1,150}-\d+|easynews-[\w.-]{1,150})$/;
const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/;
const MAX_SONGS = 5000;
const DAY = 24 * 60 * 60 * 1000;

/** Handles everything under /api/me for whoever is signed in. Returns undefined when there's no such route. */
export async function listener(request: Request, url: URL, env: ListenerEnv, email: string): Promise<unknown> {
  const match = url.pathname.match(ROUTE);
  if (!match) return undefined;
  const [, kind = "", id = "", tracks = ""] = match;
  const store = env.LISTENERS.getByName(email.toLowerCase());

  switch (`${request.method} ${kind}${id && "/id"}${tracks}`) {
    case "GET ":
      return store.personal();
    case "GET stats": {
      const days = Number(url.searchParams.get("days"));
      return store.stats(days > 0 ? Date.now() - days * DAY : 0);
    }
    case "PUT favourites/id":
    case "DELETE favourites/id":
      await store.setFavourite(trackId(id), request.method === "PUT");
      return null;
    case "PUT wishlist/id": {
      const album = readWish(id, await readBody(request));
      await store.addWish(album);
      return album;
    }
    case "DELETE wishlist/id":
      await store.removeWish(id);
      return null;
    case "POST playlists": {
      const playlist = readPlaylist(crypto.randomUUID(), await readBody(request));
      await store.createPlaylist(playlist);
      return playlist;
    }
    case "PUT playlists/id": {
      const playlist = readPlaylist(id, await readBody(request));
      if (!(await store.updatePlaylist(playlist))) throw deleted();
      return playlist;
    }
    case "DELETE playlists/id":
      await store.deletePlaylist(id);
      return null;
    case "POST playlists/id/tracks": {
      const playlist = await store.addToPlaylist(id, trackId((await readBody(request)).trackId));
      if (!playlist) throw deleted();
      return playlist;
    }
    case "PUT plays/id": {
      const { seconds, trackId: track } = await readBody(request);
      if (!UUID.test(id) || typeof seconds !== "number" || !(seconds >= 0 && seconds <= 86_400)) {
        throw new BadRequest("Unexpected request.");
      }
      await store.savePlay(id, trackId(track), Math.round(seconds));
      return null;
    }
    case "PUT progress": {
      const body = await readBody(request);
      const albumId = text(body.albumId, "albumId");
      const track = trackId(body.trackId);
      const time = Number(body.time);
      const duration = Number(body.duration ?? 0);
      if (!Number.isFinite(time) || time < 0 || !Number.isFinite(duration) || duration < 0) {
        throw new BadRequest("Unexpected request.");
      }
      await store.saveBookProgress(albumId, track, time, duration);
      return null;
    }
  }
  return undefined;
}

const deleted = () => new BadRequest("That playlist has been deleted.");

function readPlaylist(id: string, input: Record<string, unknown>): Playlist {
  if (!Array.isArray(input.trackIds) || input.trackIds.length > MAX_SONGS) {
    throw new BadRequest(`A playlist can have up to ${MAX_SONGS} songs.`);
  }
  return { id, name: text(input.name, "playlist name"), trackIds: [...new Set(input.trackIds.map(trackId))] };
}

function readWish(id: string, input: Record<string, unknown>): CatalogAlbum {
  const { artistId, year } = input;
  if (!UUID.test(id)) throw new BadRequest("Unexpected request.");
  return {
    id,
    title: text(input.title, "title"),
    artist: input.artist ? text(input.artist, "artist") : null,
    artistId: typeof artistId === "string" && UUID.test(artistId) ? artistId : null,
    year: Number.isInteger(year) ? (year as number) : null,
    type: input.type ? text(input.type, "type") : null,
    artUrl: coverUrl(id),
  };
}

function trackId(value: unknown): string {
  if (typeof value !== "string" || !TRACK_ID.test(value)) throw new BadRequest("Unexpected request.");
  return value;
}
