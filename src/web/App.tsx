import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Album } from "../shared/types";
import { AlbumPage } from "./AlbumPage";
import { DiscoverArtistPage, DiscoverPage, ownedLookup } from "./DiscoverPage";
import { FreeAlbumPage, FreePage } from "./FreePage";
import { PlayerBar } from "./PlayerBar";
import { artistsOf } from "./search";
import { FavouritesPage, PlaylistPage, PlaylistsPage, type SongsById } from "./Playlists";
import { QueuePage } from "./QueuePage";
import { AlbumGrid, ArtistList, ArtistPage, LibraryTabs, SearchPage } from "./Shelf";
import { SongMenu } from "./SongMenu";
import { StatsPage } from "./StatsPage";
import { useLibrary } from "./useLibrary";
import { useListening } from "./useListening";
import { PersonalContext, usePersonal } from "./usePersonal";
import { usePlayer, type Player } from "./usePlayer";
import type { Song } from "./useQueue";
import { WishlistPage } from "./WishlistPage";
import { searchLink, useRoute, type Route } from "./useRoute";

export function App() {
  const { albums, error, loading, reload } = useLibrary();
  const songs = useMemo(() => songsById(albums ?? []), [albums]);
  const livePlayer = usePlayer();
  useListening(livePlayer);
  const player = withLatestNames(livePlayer, songs);
  const route = useRoute();
  const { message, say } = useMessage();
  const personal = usePersonal(say);
  const [menuSong, setMenuSong] = useState<Song | null>(null);
  const isDiscover = ["discover", "discover-artist", "wishlist", "free", "free-album"].includes(route.page);

  return (
    <PersonalContext value={{ personal, openMenu: setMenuSong }}>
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
          {!albums && !error && !isDiscover && <p className="notice">Loading your music…</p>}
          {albums?.length === 0 && !isDiscover && (
            <div className="notice">
              <h1>No music here yet</h1>
              <p>Save an album to TorBox, or head to <a className="text" href="#discover">Discover</a> to find music.</p>
            </div>
          )}
          {(isDiscover || (albums && albums.length > 0)) && (
            <Page
              route={route}
              albums={albums ?? []}
              songs={songs}
              player={player}
              say={say}
              onEdited={() => reload(false)}
              onAdded={() => reload(true)}
            />
          )}
        </main>
        <p className="message" role="status">{message}</p>
        <PlayerBar player={player} />
        {menuSong && <SongMenu song={menuSong} player={player} say={say} onClose={() => setMenuSong(null)} />}
      </div>
    </PersonalContext>
  );
}

interface PageProps {
  route: Route;
  albums: Album[];
  songs: SongsById;
  player: Player;
  say(message: string): void;
  onEdited(): Promise<void>;
  onAdded(): Promise<void>;
}

function Page({ route, albums, songs, player, say, onEdited, onAdded }: PageProps) {
  const playingId = player.album?.id;
  if (route.page === "discover") {
    return <DiscoverPage albums={albums} player={player} say={say} onAdded={onAdded} />;
  }
  if (route.page === "discover-artist") {
    return <DiscoverArtistPage id={route.id} albums={albums} player={player} say={say} onAdded={onAdded} />;
  }
  if (route.page === "wishlist") return <WishlistPage owned={ownedLookup(albums)} player={player} />;
  if (route.page === "free") return <FreePage query={route.query} albums={albums} />;
  if (route.page === "free-album") {
    const { site, id } = route;
    return (
      <FreeAlbumPage key={site + id} site={site} id={id} albums={albums} player={player} say={say} onChanged={onEdited} />
    );
  }
  if (route.page === "search") return <SearchPage query={route.query} albums={albums} player={player} />;
  if (route.page === "artist") return <ArtistPage name={route.name} albums={albums} playingId={playingId} />;
  if (route.page === "favourites") return <FavouritesPage songs={songs} player={player} />;
  if (route.page === "playlist") return <PlaylistPage key={route.id} id={route.id} songs={songs} player={player} />;
  if (route.page === "queue") return <QueuePage player={player} />;
  if (route.page === "playlists") {
    return (
      <>
        <LibraryTabs page="playlists" />
        <PlaylistsPage songs={songs} />
      </>
    );
  }
  if (route.page === "stats") {
    return (
      <>
        <LibraryTabs page="stats" />
        <StatsPage songs={songs} player={player} />
      </>
    );
  }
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

function songsById(albums: Album[]): SongsById {
  return new Map(albums.flatMap((album) => album.tracks.map((track) => [track.id, { album, track }] as const)));
}

/** The queue keeps songs as they were when added, so show any names found or corrected since. */
function withLatestNames(player: Player, songs: SongsById): Player {
  return {
    ...player,
    ...(player.track && songs.get(player.track.id)),
    upcoming: player.upcoming.map((song) => ({ ...song, ...songs.get(song.track.id) })),
  };
}

/** A short confirmation that clears itself. */
function useMessage() {
  const [message, setMessage] = useState("");
  const timer = useRef(0);
  const say = useCallback((text: string) => {
    setMessage(text);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMessage(""), 5000);
  }, []);
  return { message, say };
}
