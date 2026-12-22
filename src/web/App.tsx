import { useEffect, useState } from "react";
import type { Album } from "../shared/types";
import { AlbumPage } from "./AlbumPage";
import { PlayerBar } from "./PlayerBar";
import { artistsOf } from "./search";
import { AlbumGrid, ArtistList, ArtistPage, LibraryTabs, SearchPage } from "./Shelf";
import { useLibrary } from "./useLibrary";
import { usePlayer, type Player } from "./usePlayer";
import { searchLink, useRoute, type Route } from "./useRoute";

export function App() {
  const { albums, error, loading, reload } = useLibrary();
  const player = withLatestNames(usePlayer(), albums);
  const route = useRoute();

  return (
    <div className="app">
      <header>
        <a className="wordmark" href="#">Debridspot</a>
        <SearchBox route={route} />
        <button className="text" onClick={() => reload(true)} disabled={loading}>
          {loading ? "Checking TorBox…" : "Check for new music"}
        </button>
      </header>
      <main>
        {error && (
          <div className="notice" role="alert">
            <p>{error}</p>
            <button className="text" onClick={() => reload(true)}>Try again</button>
          </div>
        )}
        {!albums && !error && <p className="notice">Loading your music…</p>}
        {albums?.length === 0 && (
          <div className="notice">
            <h1>No music here yet</h1>
            <p>Save an album to TorBox, then choose “Check for new music”.</p>
          </div>
        )}
        {albums && albums.length > 0 && (
          <Page route={route} albums={albums} player={player} onEdited={() => reload(false)} />
        )}
      </main>
      <PlayerBar player={player} />
    </div>
  );
}

interface PageProps {
  route: Route;
  albums: Album[];
  player: Player;
  onEdited(): Promise<void>;
}

function Page({ route, albums, player, onEdited }: PageProps) {
  const playingId = player.album?.id;
  if (route.page === "search") return <SearchPage query={route.query} albums={albums} player={player} />;
  if (route.page === "artist") return <ArtistPage name={route.name} albums={albums} playingId={playingId} />;
  if (route.page === "artists") {
    return (
      <>
        <LibraryTabs page="artists" />
        <ArtistList artists={artistsOf(albums)} albums={albums} />
      </>
    );
  }
  const open = route.page === "album" && albums.find((album) => album.id === route.id);
  if (open) return <AlbumPage key={open.id} album={open} player={player} onEdited={onEdited} />;
  return (
    <>
      <LibraryTabs page="albums" />
      <AlbumGrid albums={albums} playingId={playingId} />
    </>
  );
}

function SearchBox({ route }: { route: Route }) {
  const query = route.page === "search" ? route.query : "";
  const [text, setText] = useState(query);

  // Follows Back and Forward, without disturbing the spaces someone is still typing.
  useEffect(() => setText((now) => (now.trim() === query ? now : query)), [query]);

  function change(value: string) {
    setText(value);
    const next = value.trim() ? searchLink(value.trim()) : "#";
    // One step in the browser's history for each search, not for each letter.
    if (route.page === "search") location.replace(next);
    else if (value.trim()) location.hash = next;
  }

  return (
    <input
      type="search"
      className="search"
      placeholder="Search your music"
      aria-label="Search your music"
      value={text}
      onChange={(event) => change(event.target.value)}
    />
  );
}

/** The player keeps the album as it was when it started, so show any names found or corrected since. */
function withLatestNames(player: Player, albums: Album[] | null): Player {
  const album = albums?.find((a) => a.id === player.album?.id);
  const track = album?.tracks.find((t) => t.id === player.track?.id);
  return album && track ? { ...player, album, track } : player;
}
