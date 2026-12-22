import { useState, type FormEvent } from "react";
import type { Album } from "../shared/types";
import { messageFrom, request } from "./useLibrary";

export function EditAlbum({ album, onDone }: { album: Album; onDone(changed: boolean): Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(change: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await change();
      await onDone(true);
    } catch (cause) {
      setError(messageFrom(cause, "Couldn't save your changes."));
      setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? "").trim();
    void run(() =>
      request("/api/albums/details", "PUT", {
        id: album.id,
        title: value("title"),
        artist: value("artist") || null,
        year: value("year") ? Number(value("year")) : null,
        mediaKind: value("mediaKind") === "audiobook" ? "audiobook" : "music",
        trackTitles: Object.fromEntries(album.tracks.map((track) => [track.id, value(track.id)])),
      }),
    );
  }

  const undo = () => run(() => request(`/api/albums/details?id=${encodeURIComponent(album.id)}`, "DELETE"));

  return (
    <form className="edit" onSubmit={save}>
      <h1>Edit details</h1>
      <label>
        Type
        <select name="mediaKind" defaultValue={album.kind === "audiobook" ? "audiobook" : "music"}>
          <option value="music">Music Album</option>
          <option value="audiobook">Audiobook</option>
        </select>
      </label>
      <label>
        Title
        <input name="title" defaultValue={album.title} required maxLength={500} />
      </label>
      <label>
        Artist / Author
        <input name="artist" defaultValue={album.artist ?? ""} maxLength={500} />
      </label>
      <label className="edit-year">
        Year
        <input name="year" defaultValue={album.year ?? ""} inputMode="numeric" pattern="[1-9][0-9]{3}" title="Four digits" />
      </label>
      <fieldset>
        <legend>Songs</legend>
        {album.tracks.map((track, index) => (
          <input
            key={track.id}
            name={track.id}
            defaultValue={track.title}
            aria-label={`Song ${index + 1}`}
            required
            maxLength={500}
          />
        ))}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <div className="album-actions">
        <button className="primary" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => void onDone(false)}>Cancel</button>
        {album.edited && (
          <button type="button" className="text" disabled={busy} onClick={undo}>Go back to the original names</button>
        )}
      </div>
    </form>
  );
}
