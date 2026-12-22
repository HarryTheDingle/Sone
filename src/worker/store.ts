import { DurableObject } from "cloudflare:workers";
import type { AlbumDetails } from "../shared/details";

/** The household's saved album details. There is one instance, shared by everyone who signs in. */
export class LibraryStore extends DurableObject {
  private readonly sql = this.ctx.storage.sql;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    this.sql.exec("CREATE TABLE IF NOT EXISTS album_details (album_id TEXT PRIMARY KEY, details TEXT NOT NULL)");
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
}
