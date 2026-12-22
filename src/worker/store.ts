import { DurableObject } from "cloudflare:workers";
import type { AlbumDetails } from "../shared/details";
import type { SavedEasynewsTrack } from "../shared/types";

/** The household's saved album details and saved Easynews tracks. */
export class LibraryStore extends DurableObject {
  private readonly sql = this.ctx.storage.sql;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    this.sql.exec("CREATE TABLE IF NOT EXISTS album_details (album_id TEXT PRIMARY KEY, details TEXT NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS easynews_tracks (track_id TEXT PRIMARY KEY, data TEXT NOT NULL)");
  }

  all(): Record<string, AlbumDetails> {
    const rows = this.sql.exec<{ album_id: string; details: string }>("SELECT album_id, details FROM album_details");
    return Object.fromEntries([...rows].map((row) => [row.album_id, JSON.parse(row.details) as AlbumDetails]));
  }

  get(albumId: string): AlbumDetails | null {
    const [row] = this.sql.exec<{ details: string }>("SELECT details FROM album_details WHERE album_id = ?", albumId);
    return row ? (JSON.parse(row.details) as AlbumDetails) : null;
  }

  save(albumId: string, details: AlbumDetails): void {
    this.sql.exec("INSERT OR REPLACE INTO album_details VALUES (?, ?)", albumId, JSON.stringify(details));
  }

  remove(albumId: string): void {
    this.sql.exec("DELETE FROM album_details WHERE album_id = ?", albumId);
  }

  listEasynewsTracks(): SavedEasynewsTrack[] {
    const rows = this.sql.exec<{ data: string }>("SELECT data FROM easynews_tracks");
    return [...rows]
      .map((row) => JSON.parse(row.data) as SavedEasynewsTrack)
      .sort((a, b) => a.addedAt - b.addedAt);
  }

  getEasynewsTrack(trackId: string): SavedEasynewsTrack | null {
    const [row] = this.sql.exec<{ data: string }>("SELECT data FROM easynews_tracks WHERE track_id = ?", trackId);
    return row ? (JSON.parse(row.data) as SavedEasynewsTrack) : null;
  }

  saveEasynewsTrack(track: SavedEasynewsTrack): void {
    this.sql.exec("INSERT OR REPLACE INTO easynews_tracks VALUES (?, ?)", track.id, JSON.stringify(track));
  }

  removeEasynewsTrack(trackId: string): void {
    this.sql.exec("DELETE FROM easynews_tracks WHERE track_id = ?", trackId);
  }
}
