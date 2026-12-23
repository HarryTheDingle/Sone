import { useState } from "react";
import {
  BookIcon,
  ChartIcon,
  CompassIcon,
  HeartFullIcon,
  HomeIcon,
  LibraryIcon,
  PlusIcon,
} from "./icons";
import { Logo } from "./Logo";
import { useShared } from "./usePersonal";
import { playlistLink, type Route } from "./useRoute";

export function Sidebar({ route }: { route: Route }) {
  const { personal } = useShared();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const favourites = personal.favourites ?? [];
  const playlists = personal.playlists ?? [];

  async function submitPlaylist(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const created = await personal.createPlaylist(trimmed, []);
    setName("");
    setCreating(false);
    if (created) location.hash = playlistLink(created.id);
  }

  const isDiscover = route.page === "discover" || route.page === "discover-artist" || route.page === "discover-album";

  return (
    <>
      <aside className="sidebar" aria-label="Primary navigation">
        <div className="sidebar-card">
          <a className="brand" href="#">
            <Logo />
            <span>Sone</span>
          </a>
          <nav className="nav-list">
            <a href="#" aria-current={route.page === "home" ? "page" : undefined}>
              <HomeIcon />
              <span>Home</span>
            </a>
            <a href="#discover" aria-current={isDiscover ? "page" : undefined}>
              <CompassIcon />
              <span>Discover</span>
            </a>
            <a href="#audiobooks" aria-current={route.page === "audiobooks" ? "page" : undefined}>
              <BookIcon />
              <span>Audiobooks</span>
            </a>
            <a href="#albums" aria-current={route.page === "albums" || route.page === "artists" ? "page" : undefined}>
              <LibraryIcon />
              <span>Your Library</span>
            </a>
            <a href="#stats" aria-current={route.page === "stats" ? "page" : undefined}>
              <ChartIcon />
              <span>Stats</span>
            </a>
          </nav>
        </div>

        <div className="sidebar-card sidebar-library">
          <div className="sidebar-lib-head">
            <a href="#playlists" className="sidebar-lib-title">
              <LibraryIcon />
              <span>Playlists</span>
            </a>
            <button
              type="button"
              className="icon-sm"
              title="Create playlist"
              aria-label="Create playlist"
              onClick={() => setCreating((v) => !v)}
            >
              <PlusIcon />
            </button>
          </div>

          {creating && (
            <form className="sidebar-create" onSubmit={submitPlaylist}>
              <input
                type="text"
                placeholder="Playlist name…"
                aria-label="New playlist name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoFocus
              />
              <button type="submit" className="sp-btn-sm" disabled={!name.trim()}>
                Create
              </button>
            </form>
          )}

          <ul className="sidebar-playlists">
            <li>
              <a href="#favourites" aria-current={route.page === "favourites" ? "page" : undefined}>
                <span className="liked-tile" aria-hidden="true">
                  <HeartFullIcon />
                </span>
                <span className="sidebar-pl-meta">
                  <strong>Liked Songs</strong>
                  <span>{favourites.length} {favourites.length === 1 ? "song" : "songs"}</span>
                </span>
              </a>
            </li>
            {playlists.map((pl) => (
              <li key={pl.id}>
                <a
                  href={playlistLink(pl.id)}
                  aria-current={route.page === "playlist" && route.id === pl.id ? "page" : undefined}
                >
                  <span className="pl-tile" aria-hidden="true">
                    {pl.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="sidebar-pl-meta">
                    <strong>{pl.name}</strong>
                    <span>{pl.trackIds.length} {pl.trackIds.length === 1 ? "song" : "songs"}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <nav className="mobile-nav" aria-label="Mobile navigation">
        <a href="#" aria-current={route.page === "home" ? "page" : undefined}>
          <HomeIcon />
          <span>Home</span>
        </a>
        <a href="#discover" aria-current={isDiscover || route.page === "search" ? "page" : undefined}>
          <CompassIcon />
          <span>Search</span>
        </a>
        <a href="#audiobooks" aria-current={route.page === "audiobooks" ? "page" : undefined}>
          <BookIcon />
          <span>Audiobooks</span>
        </a>
        <a
          href="#albums"
          aria-current={
            route.page === "albums" ||
            route.page === "artists" ||
            route.page === "playlists" ||
            route.page === "favourites"
              ? "page"
              : undefined
          }
        >
          <LibraryIcon />
          <span>Library</span>
        </a>
      </nav>
    </>
  );
}
