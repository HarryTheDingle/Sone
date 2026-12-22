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
            <span className="brand-dot" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
                <path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Zm4.58 14.42a.75.75 0 0 1-1.03.25c-2.82-1.72-6.37-2.11-10.55-1.15a.75.75 0 1 1-.33-1.46c4.57-1.05 8.5-.6 11.66 1.33a.75.75 0 0 1 .25 1.03Zm1.22-2.72a.94.94 0 0 1-1.29.31c-3.23-1.98-8.15-2.56-11.97-1.4a.94.94 0 0 1-.55-1.8c4.36-1.32 9.78-.68 13.5 1.6a.94.94 0 0 1 .31 1.29Zm.11-2.83C14.04 8.57 7.66 8.36 3.96 9.48a1.12 1.12 0 1 1-.65-2.15c4.24-1.29 11.29-1.04 15.74 1.6a1.12 1.12 0 0 1-1.14 1.94Z" />
              </svg>
            </span>
            <span>Debridspot</span>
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
