import { useEffect, useRef, useState, type FormEvent } from "react";
import { SongNames } from "./Songs";
import { Sleeve } from "./Sleeve";
import { useShared } from "./usePersonal";
import type { Player } from "./usePlayer";
import type { Song } from "./useQueue";
import { albumLink } from "./useRoute";

interface Props {
  song: Song;
  player: Player;
  say(message: string): void;
  onClose(): void;
}

export function SongMenu({ song, player, say, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { personal } = useShared();
  const [busy, setBusy] = useState(false);
  const { album, track } = song;
  const close = () => dialog.current?.close();

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  function queue(add: (song: Song) => void, message: string) {
    add(song);
    say(message);
    close();
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name")).trim();
    if (!name) return;
    setBusy(true);
    const created = await personal.createPlaylist(name, [track.id]);
    if (created) say(`Added to ${created.name}.`);
    close();
  }

  const liked = (personal.favourites ?? []).includes(track.id);

  return (
    <dialog
      ref={dialog}
      className="menu"
      aria-label={`More for ${track.title}`}
      onClose={onClose}
      onClick={(event) => event.target === event.currentTarget && close()}
    >
      <div className="menu-body">
        <div className="song">
          <Sleeve album={album} />
          <SongNames title={track.title} detail={album.artist ?? album.title} />
        </div>
        <button
          onClick={() => {
            personal.toggleFavourite(song);
            say(liked ? "Removed from Liked Songs." : "Saved to Liked Songs.");
            close();
          }}
        >
          {liked ? "Remove from Liked Songs" : "Save to Liked Songs"}
        </button>
        <button onClick={() => queue(player.playNext, "Playing next.")}>Play next</button>
        <button onClick={() => queue(player.addToQueue, "Added to the queue.")}>Add to queue</button>
        <button
          onClick={() => {
            const ext = track.format.toLowerCase();
            const filename = `${track.title}.${ext}`;
            const sep = track.url.includes("?") ? "&" : "?";
            const a = document.createElement("a");
            a.href = `${track.url}${sep}download=1&name=${encodeURIComponent(filename)}`;
            a.download = filename;
            a.style.display = "none";
            document.body.appendChild(a);
            a.click();
            a.remove();
            say(`Downloading “${track.title}” to your Downloads folder…`);
            close();
          }}
        >
          Download to PC
        </button>
        <a href={albumLink(album.id)} onClick={close}>Go to album</a>
        {personal.playlists && (
          <>
            <h2>Add to a playlist</h2>
            {personal.playlists.map((playlist) => (
              <button
                key={playlist.id}
                onClick={() => {
                  void personal.addToPlaylist(playlist, song);
                  close();
                }}
              >
                {playlist.name}
              </button>
            ))}
            <NewPlaylistForm busy={busy} onSubmit={create} />
          </>
        )}
        <button className="menu-close" onClick={close}>Close</button>
      </div>
    </dialog>
  );
}

export function NewPlaylistForm({ busy, onSubmit }: { busy: boolean; onSubmit(event: FormEvent<HTMLFormElement>): void }) {
  return (
    <form className="new-playlist" onSubmit={onSubmit}>
      <input name="name" placeholder="New playlist name" aria-label="New playlist name" required maxLength={500} />
      <button className="secondary" disabled={busy}>Create</button>
    </form>
  );
}
