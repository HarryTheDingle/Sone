import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Halo } from "../app/Halo";
import { ACCENTS, isAccent, type Accent } from "../app/theme";
import type { Album, UserProfile } from "../shared/types";
import { AlbumPage } from "./AlbumPage";
import { AudiobooksPage } from "./AudiobooksPage";
import { DiscoverAlbumPage, DiscoverArtistPage, DiscoverPage, UnifiedSearchPage } from "./DiscoverPage";
import { FreeAlbumPage, FreePage } from "./FreePage";
import { HomePage } from "./HomePage";
import { InstallAppBanner } from "./InstallAppBanner";
import { Logo } from "./Logo";
import { BackIcon, ForwardIcon, RefreshIcon, SearchIcon } from "./icons";
import { ownedLookup } from "./owned";
import { PlayerBar } from "./PlayerBar";
import { FavouritesPage, PlaylistPage, PlaylistsPage, type SongsById } from "./Playlists";
import { ProfilePage } from "./ProfilePage";
import { QueuePage } from "./QueuePage";
import { artistsOf, search as searchLibrary } from "./search";
import { AlbumGrid, ArtistList, ArtistPage, LibraryTabs } from "./Shelf";
import { Sidebar } from "./Sidebar";
import { SongMenu } from "./SongMenu";
import { StatsPage } from "./StatsPage";
import { useLibrary, type LibraryScope } from "./useLibrary";
import { useListening } from "./useListening";
import { useMediaSession } from "./useMediaSession";
import { PersonalContext, usePersonal } from "./usePersonal";
import { usePlayer, type Player } from "./usePlayer";
import type { Song } from "./useQueue";
import { WishlistPage } from "./WishlistPage";
import { searchLink, useRoute, type Route } from "./useRoute";

const ACCENT_KEY = "sone.accent";

function readAccent(): Accent {
  try {
    const saved = localStorage.getItem(ACCENT_KEY);
    return isAccent(saved) ? saved : "orchid";
  } catch {
    return "orchid";
  }
}

export function App() {
  const [accent, setAccentState] = useState<Accent>(readAccent);
  const [authState, setAuthState] = useState<"checking" | "in" | "out">("checking");
  const [profile, setProfile] = useState<UserProfile | null>(null);

  const setAccent = useCallback((next: Accent) => {
    setAccentState(next);
    try {
      localStorage.setItem(ACCENT_KEY, next);
    } catch {
      // Ignore storage errors.
    }
  }, []);

  useEffect(() => {
    let alive = true;
    fetch("/api/profile", { credentials: "same-origin" })
      .then(async (res) => {
        if (!alive) return;
        if (res.status === 401 || res.status === 403) {
          setAuthState("out");
          return;
        }
        if (res.ok) {
          setProfile((await res.json()) as UserProfile);
        }
        setAuthState("in");
      })
      .catch(() => {
        if (alive) setAuthState("in");
      });
    return () => {
      alive = false;
    };
  }, []);

  if (authState === "out") {
    return (
      <div className="app" style={{ "--accent": ACCENTS[accent] } as React.CSSProperties}>
        <Halo color={ACCENTS[accent]} />
        <WebSignIn onSignedIn={() => location.reload()} />
      </div>
    );
  }

  return <SignedInApp accent={accent} setAccent={setAccent} profile={profile} />;
}

function WebSignIn({ onSignedIn }: { onSignedIn(): void }) {
  const [mode, setMode] = useState<"password" | "qr">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState<{ code: string; link: string; qrcode: string } | null>(null);
  const [qrLoading, setQrLoading] = useState(false);

  const startQr = useCallback(async () => {
    setQrLoading(true);
    setError(null);
    setQr(null);
    try {
      const res = await fetch("/api/auth/qr/create", { method: "POST", credentials: "same-origin" });
      const body = (await res.json().catch(() => null)) as { code?: string; link?: string; qrcode?: string; error?: string } | null;
      if (!res.ok || !body?.code || !body.link || !body.qrcode) {
        setError(body?.error || "Couldn't generate a Stremio QR code.");
        return;
      }
      setQr({ code: body.code, link: body.link, qrcode: body.qrcode });
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setQrLoading(false);
    }
  }, []);

  useEffect(() => {
    if (mode !== "qr") return;
    void startQr();
  }, [mode, startQr]);

  useEffect(() => {
    if (mode !== "qr" || !qr) return;
    let alive = true;
    const poll = async () => {
      try {
        const res = await fetch("/api/auth/qr/poll", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ code: qr.code }),
        });
        const body = (await res.json().catch(() => null)) as { status?: string; error?: string } | null;
        if (!alive) return;
        if (res.ok && body?.status === "ok") {
          onSignedIn();
          return;
        }
        if (!res.ok) {
          setError(body?.error || "That account isn't allowed on this Sone server.");
          setQr(null);
        }
      } catch {
        // Keep polling on transient network blips.
      }
    };
    const timer = window.setInterval(() => void poll(), 2500);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [mode, qr, onSignedIn]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const body = (await res.json().catch(() => null)) as { error?: string; ok?: boolean } | null;
      if (!res.ok) {
        setError(body?.error || "Couldn't sign in. Check your Lumen email and password.");
        return;
      }
      onSignedIn();
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="web-signin">
      <div className="web-signin-card">
        <Logo />
        <h1>Sone</h1>
        {mode === "password" ? (
          <form className="web-signin-form" onSubmit={(e) => void submit(e)}>
            <p className="web-signin-sub">Sign in with your Lumen / Stremio account.</p>
            <label>
              <span>Email</span>
              <input
                type="email"
                autoComplete="username"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            <label>
              <span>Password</span>
              <input
                type="password"
                autoComplete="current-password"
                placeholder="Lumen password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>
            {error && <p className="web-signin-error" role="alert">{error}</p>}
            <button type="submit" className="primary" disabled={busy || !email.trim() || !password}>
              {busy ? "Signing in…" : "Sign in"}
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setError(null);
                setMode("qr");
              }}
            >
              Sign in with Stremio QR code
            </button>
          </form>
        ) : (
          <div className="web-signin-qr">
            <p className="web-signin-sub">Scan with your phone or open link.stremio.com to approve.</p>
            {qrLoading && <p className="web-signin-sub">Generating QR code…</p>}
            {qr && (
              <>
                <div className="qr-frame">
                  <img src={qr.qrcode} alt={`Stremio pairing QR code ${qr.code}`} width={200} height={200} />
                </div>
                <p className="qr-code">{qr.code}</p>
                <a className="primary" href={qr.link} target="_blank" rel="noreferrer">
                  Open link.stremio.com
                </a>
                <p className="web-signin-sub">Waiting for approval…</p>
              </>
            )}
            {error && <p className="web-signin-error" role="alert">{error}</p>}
            <div className="qr-actions">
              <button type="button" className="secondary" onClick={() => void startQr()} disabled={qrLoading}>
                New code
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setError(null);
                  setMode("password");
                }}
              >
                Use email &amp; password
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

function SignedInApp({
  accent,
  setAccent,
  profile,
}: {
  accent: Accent;
  setAccent(next: Accent): void;
  profile: UserProfile | null;
}) {
  const { albums, error, loading, reload, scope, setScope } = useLibrary();
  const songs = useMemo(() => songsById(albums ?? []), [albums]);
  const { message, say } = useMessage();
  const personal = usePersonal(say);
  const livePlayer = usePlayer();
  const player = withLatestNames(livePlayer, songs);
  useListening(player, personal.saveBookProgress);
  useMediaSession(player);
  const route = useRoute();
  const [menuSong, setMenuSong] = useState<Song | null>(null);

  const isDiscover = [
    "discover",
    "discover-artist",
    "discover-album",
    "audiobooks",
    "search",
    "wishlist",
    "free",
    "free-album",
    "profile",
  ].includes(route.page);

  return (
    <PersonalContext value={{ personal, openMenu: setMenuSong }}>
      <div
        className={`app${player.track ? " has-player" : ""}`}
        style={{ "--accent": ACCENTS[accent] } as React.CSSProperties}
      >
        <Halo color={ACCENTS[accent]} />
        <div className="shell">
          <Sidebar route={route} />
          <div className="stage">
            <header className="topbar">
              <div className="history-nav">
                <button type="button" className="circle-btn" onClick={() => history.back()} aria-label="Go back">
                  <BackIcon />
                </button>
                <button type="button" className="circle-btn" onClick={() => history.forward()} aria-label="Go forward">
                  <ForwardIcon />
                </button>
              </div>
              <SearchBox route={route} />
              <div className="topbar-actions">
                <button
                  type="button"
                  className="sync-btn"
                  onClick={() => reload(true)}
                  disabled={loading}
                  title="Refresh TorBox library"
                >
                  <RefreshIcon />
                  <span>{loading ? "Syncing…" : "Sync"}</span>
                </button>
                {profile && (
                  <a
                    href="#profile"
                    className="profile-pill"
                    aria-current={route.page === "profile" ? "page" : undefined}
                    title={`${profile.name} (${profile.email})`}
                  >
                    <span className="profile-avatar" aria-hidden="true">{profile.initials}</span>
                    <span className="profile-name">{profile.name}</span>
                  </a>
                )}
              </div>
            </header>

            <main>
              <InstallAppBanner say={say} />
              {error && (
                <div className="notice" role="alert">
                  <p>{error}</p>
                  <button className="secondary" onClick={() => reload(true)}>Try again</button>
                </div>
              )}
              {!albums && !error && !isDiscover && (
                <p className="notice">Loading your library…</p>
              )}
              {(albums !== null || isDiscover) && (
                <Page
                  route={route}
                  albums={albums ?? []}
                  songs={songs}
                  player={player}
                  say={say}
                  profile={profile}
                  scope={scope}
                  onScopeChange={setScope}
                  accent={accent}
                  onAccentChange={setAccent}
                  onEdited={() => reload(false)}
                  onAdded={() => reload(true)}
                />
              )}
            </main>
          </div>
        </div>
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
  profile: UserProfile | null;
  scope: LibraryScope;
  onScopeChange(scope: LibraryScope): void;
  accent: Accent;
  onAccentChange(accent: Accent): void;
  onEdited(): Promise<void>;
  onAdded(): Promise<void>;
}

function Page({
  route,
  albums,
  songs,
  player,
  say,
  profile,
  scope,
  onScopeChange,
  accent,
  onAccentChange,
  onEdited,
  onAdded,
}: PageProps) {
  const playingId = player.album?.id;
  if (route.page === "home") {
    return <HomePage albums={albums} songs={songs} player={player} />;
  }
  if (route.page === "profile") {
    return (
      <ProfilePage
        profile={profile}
        albums={albums}
        scope={scope}
        onScopeChange={onScopeChange}
        accent={accent}
        onAccentChange={onAccentChange}
        say={say}
      />
    );
  }
  if (route.page === "audiobooks") {
    return <AudiobooksPage albums={albums} player={player} say={say} onAdded={onAdded} />;
  }
  if (route.page === "discover") {
    return <DiscoverPage />;
  }
  if (route.page === "discover-artist") {
    return <DiscoverArtistPage id={route.id} albums={albums} player={player} say={say} onAdded={onAdded} />;
  }
  if (route.page === "discover-album") {
    return <DiscoverAlbumPage id={route.id} albums={albums} player={player} say={say} onAdded={onAdded} />;
  }
  if (route.page === "wishlist") return <WishlistPage owned={ownedLookup(albums)} player={player} />;
  if (route.page === "free") return <FreePage query={route.query} albums={albums} />;
  if (route.page === "free-album") {
    const { site, id } = route;
    return (
      <FreeAlbumPage key={site + id} site={site} id={id} albums={albums} player={player} say={say} onChanged={onEdited} />
    );
  }
  if (route.page === "search") {
    return (
      <UnifiedSearchPage
        query={route.query}
        albums={albums}
        player={player}
        say={say}
        onAdded={onAdded}
        libraryMatches={searchLibrary(albums, route.query)}
      />
    );
  }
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
  const musicAlbums = albums.filter((album) => album.kind !== "audiobook");
  if (route.page === "artists") {
    return (
      <>
        <LibraryTabs page="artists" />
        <ArtistList artists={artistsOf(musicAlbums)} albums={musicAlbums} />
      </>
    );
  }
  const open = route.page === "album" && albums.find((album) => album.id === route.id);
  if (open) return <AlbumPage key={open.id} album={open} player={player} onEdited={onEdited} />;
  return (
    <>
      <LibraryTabs page="albums" />
      <AlbumGrid albums={musicAlbums} playingId={playingId} player={player} />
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
    <label className="search-wrap">
      <SearchIcon />
      <input
        type="search"
        className="search"
        placeholder="Search music & audiobooks…"
        aria-label="Search library, music, and audiobooks"
        value={text}
        onChange={(event) => change(event.target.value)}
      />
    </label>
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
