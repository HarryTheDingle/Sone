import { DurableObject } from "cloudflare:workers";
import type { AlbumDetails } from "../shared/details";
import type { Album } from "../shared/types";

/** The household's saved album details. There is one instance, shared by everyone who signs in. */
export class LibraryStore extends DurableObject {
  private readonly sql = this.ctx.storage.sql;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    this.sql.exec("CREATE TABLE IF NOT EXISTS album_details (album_id TEXT PRIMARY KEY, details TEXT NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS free_albums (album_id TEXT PRIMARY KEY, album TEXT NOT NULL)");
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

  /** Free music in the library. Only the details are kept, and the songs play from the site they're on. */
  freeAlbums(): Album[] {
    const rows = this.sql.exec<{ album: string }>("SELECT album FROM free_albums");
    return [...rows].map((row) => JSON.parse(row.album) as Album);
  }

  addFreeAlbum(album: Album): void {
    this.sql.exec("INSERT OR REPLACE INTO free_albums VALUES (?, ?)", album.id, JSON.stringify(album));
  }

  removeFreeAlbum(albumId: string): void {
    this.sql.exec("DELETE FROM free_albums WHERE album_id = ?", albumId);
    this.remove(albumId);
  }

  remove(albumId: string): void {
    this.sql.exec("DELETE FROM album_details WHERE album_id = ?", albumId);
  }
}
