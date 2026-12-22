import { DurableObject } from "cloudflare:workers";
import type { Personal, Playlist, Stats } from "../shared/personal";
import type { CatalogAlbum } from "../shared/types";

/** One person's favourites, playlists and plays. Each signed-in email address has its own instance. */
export class ListenerStore extends DurableObject {
  private readonly sql = this.ctx.storage.sql;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    this.sql.exec("CREATE TABLE IF NOT EXISTS favourites (track_id TEXT PRIMARY KEY, added_at INTEGER NOT NULL)");
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS playlists (id TEXT PRIMARY KEY, name TEXT NOT NULL, track_ids TEXT NOT NULL, created_at INTEGER NOT NULL)",
    );
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS plays (id TEXT PRIMARY KEY, track_id TEXT NOT NULL, seconds INTEGER NOT NULL, played_at INTEGER NOT NULL)",
    );
    this.sql.exec("CREATE TABLE IF NOT EXISTS wishlist (id TEXT PRIMARY KEY, album TEXT NOT NULL, added_at INTEGER NOT NULL)");
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS book_progress (album_id TEXT PRIMARY KEY, track_id TEXT NOT NULL, position REAL NOT NULL, duration REAL NOT NULL, updated_at INTEGER NOT NULL)",
    );
    this.sql.exec("CREATE INDEX IF NOT EXISTS plays_by_time ON plays (played_at)");
  }

  personal(): Personal {
    const favourites = this.sql.exec<{ track_id: string }>("SELECT track_id FROM favourites ORDER BY added_at DESC, rowid DESC");
    const playlists = this.sql.exec<PlaylistRow>("SELECT id, name, track_ids FROM playlists ORDER BY created_at DESC, rowid DESC");
    const wishlist = this.sql.exec<{ album: string }>("SELECT album FROM wishlist ORDER BY added_at DESC, rowid DESC");
    const progressRows = this.sql.exec<ProgressRow>(
      "SELECT album_id, track_id, position, duration, updated_at FROM book_progress ORDER BY updated_at DESC",
    );
    const bookProgress: Record<string, import("../shared/personal").BookProgress> = {};
    for (const row of progressRows) {
      bookProgress[row.album_id] = {
        albumId: row.album_id,
        trackId: row.track_id,
        time: row.position,
        duration: row.duration,
        updatedAt: row.updated_at,
      };
    }
    return {
      favourites: [...favourites].map((row) => row.track_id),
      playlists: [...playlists].map(toPlaylist),
      wishlist: [...wishlist].map((row) => JSON.parse(row.album) as CatalogAlbum),
      bookProgress,
    };
  }

  saveBookProgress(albumId: string, trackId: string, position: number, duration: number): void {
    this.sql.exec(
      "INSERT INTO book_progress VALUES (?, ?, ?, ?, ?) ON CONFLICT (album_id) DO UPDATE SET track_id = excluded.track_id, position = excluded.position, duration = excluded.duration, updated_at = excluded.updated_at",
      albumId,
      trackId,
      position,
      duration,
      Date.now(),
    );
  }

  setFavourite(trackId: string, favourite: boolean): void {
    if (favourite) this.sql.exec("INSERT OR IGNORE INTO favourites VALUES (?, ?)", trackId, Date.now());
    else this.sql.exec("DELETE FROM favourites WHERE track_id = ?", trackId);
  }

  addWish(album: CatalogAlbum): void {
    this.sql.exec("INSERT OR IGNORE INTO wishlist VALUES (?, ?, ?)", album.id, JSON.stringify(album), Date.now());
  }

  removeWish(id: string): void {
    this.sql.exec("DELETE FROM wishlist WHERE id = ?", id);
  }

  createPlaylist(playlist: Playlist): void {
    const { id, name, trackIds } = playlist;
    this.sql.exec("INSERT OR IGNORE INTO playlists VALUES (?, ?, ?, ?)", id, name, JSON.stringify(trackIds), Date.now());
  }

  /** Returns false when the playlist has been deleted, perhaps on another device. */
  updatePlaylist({ id, name, trackIds }: Playlist): boolean {
    const updated = this.sql.exec(
      "UPDATE playlists SET name = ?, track_ids = ? WHERE id = ? RETURNING id",
      name,
      JSON.stringify(trackIds),
      id,
    );
    return [...updated].length > 0;
  }

  /** Adds to the saved list rather than replacing it, so two devices can both add songs. */
  addToPlaylist(id: string, trackId: string): Playlist | null {
    const [row] = this.sql.exec<PlaylistRow>("SELECT id, name, track_ids FROM playlists WHERE id = ?", id);
    if (!row) return null;
    const playlist = toPlaylist(row);
    if (!playlist.trackIds.includes(trackId)) {
      playlist.trackIds.push(trackId);
      this.updatePlaylist(playlist);
    }
    return playlist;
  }

  deletePlaylist(id: string): void {
    this.sql.exec("DELETE FROM playlists WHERE id = ?", id);
  }

  /** Called again with the same id as a play goes on, to update how long it lasted. */
  savePlay(id: string, trackId: string, seconds: number): void {
    this.sql.exec(
      "INSERT INTO plays VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET seconds = max(seconds, excluded.seconds)",
      id,
      trackId,
      seconds,
      Date.now(),
    );
  }

  stats(since: number): Stats {
    const rows = this.sql.exec<{ id: string; plays: number; seconds: number }>(
      "SELECT track_id AS id, count(*) AS plays, sum(seconds) AS seconds FROM plays WHERE played_at >= ? GROUP BY track_id ORDER BY plays DESC, seconds DESC",
      since,
    );
    const tracks = [...rows];
    return {
      seconds: tracks.reduce((sum, track) => sum + track.seconds, 0),
      plays: tracks.reduce((sum, track) => sum + track.plays, 0),
      tracks: tracks.map(({ id, plays }) => ({ id, plays })),
    };
  }
}

type PlaylistRow = { id: string; name: string; track_ids: string };
type ProgressRow = { album_id: string; track_id: string; position: number; duration: number; updated_at: number };

function toPlaylist(row: PlaylistRow): Playlist {
  return { id: row.id, name: row.name, trackIds: JSON.parse(row.track_ids) as string[] };
}
