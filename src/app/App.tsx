import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Album, UserProfile } from "../shared/types";
import { ownedLookup } from "../web/owned";
import { request, useLibrary } from "../web/useLibrary";
import { usePersonal } from "../web/usePersonal";
import type { Song } from "../web/useQueue";
import { SharedContext, type Shared } from "./context";
import { Halo } from "./Halo";
import { BookIcon, HomeIcon, LibraryIcon, SearchIcon } from "./icons";
import { listen, native } from "./native";
import { NowPlaying } from "./NowPlaying";
import { TABS, useNav, type Route, type Tab } from "./routes";
import { AlbumScreen } from "./screens/AlbumScreen";
import { Books } from "./screens/Books";
import { CatalogueAlbum, CatalogueArtist, CatalogueBook, FreeAlbum } from "./screens/Catalogue";
import { Home } from "./screens/Home";
import { Albums, Artist, Artists, Library, Liked, PlaylistScreen, SavedScreen, Wishlist } from "./screens/Library";
import { ReadScreen } from "./screens/ReadScreen";
import { Search } from "./screens/Search";
import { Settings } from "./screens/Settings";
import { StatsScreen } from "./screens/Stats";
import { SheetHost } from "./Sheet";
import { SignIn } from "./SignIn";
import { Stack } from "./Stack";
import { ACCENTS, isAccent, type Accent } from "./theme";
import { usePhonePlayer } from "./usePhonePlayer";
import { useSaved } from "./useSaved";
import { useUpdate } from "./useUpdate";
import { Loading } from "./ui";
import { forget, hasKept, wasKept } from "./website";

interface Props {
  isSignedIn: boolean;
  accent: string | null;
  recent: string[];
}

export function App({ isSignedIn, accent: savedAccent, recent }: Props) {
  const [session, setSession] = useState<"in" | "out" | "expired">(isSignedIn ? "in" : hasKept() ? "expired" : "out");
  /** Changes when someone signs in, to load everything again. */
  const [visit, setVisit] = useState(0);
  const [accent, setAccent] = useState<Accent>(isAccent(savedAccent) ? savedAccent : "orchid");

  // The library can still be looked at, and saved music played, after a sign-in runs out.
  useEffect(() => listen(native.addListener("signedOut", () => setSession((now) => (now === "in" ? "expired" : now)))), []);

  useEffect(() => (session === "out" ? listen(native.addListener("back", () => void native.leave())) : undefined), [session]);

  const signIn = useCallback(async (email?: string, password?: string): Promise<string | null> => {
    const result = await native.signIn(email && password ? { email, password } : undefined);
    if (!result.signedIn) return result.error || "Couldn't sign in. Check your Lumen email and password.";
    setSession("in");
    setVisit((n) => n + 1);
    return null;
  }, []);

  const signInToken = useCallback(async (token: string): Promise<string | null> => {
    const result = await native.signIn({ token });
    if (!result.signedIn) return result.error || "Couldn't save your Stremio session.";
    setSession("in");
    setVisit((n) => n + 1);
    return null;
  }, []);

  const signOut = useCallback(async () => {
    await forget();
    await native.write({ key: "recent", value: "" });
    await native.write({ key: "queue", value: "" });
    await native.signOut();
    location.reload();
  }, []);

  const chooseAccent = useCallback((next: Accent) => {
    setAccent(next);
    void native.write({ key: "accent", value: next });
  }, []);

  return (
    <div className="app" style={{ "--accent": ACCENTS[accent] } as React.CSSProperties}>
      {session === "out" ? (
        <>
          <Halo color={ACCENTS[accent]} />
          <SignIn
            onSignIn={(email, password) => signIn(email, password)}
            onSignInToken={(token) => signInToken(token)}
          />
        </>
      ) : (
        <Listening
          key={visit}
          isExpired={session === "expired"}
          recentIds={recent}
          accent={accent}
          setAccent={chooseAccent}
          signIn={() => setSession("out")}
          signOut={() => void signOut()}
        />
      )}
    </div>
  );
}

interface ListeningProps extends Pick<Shared, "accent" | "setAccent" | "signIn" | "signOut"> {
  isExpired: boolean;
  recentIds: string[];
}

const LABELS: Record<Tab, { label: string; icon: ReactNode }> = {
  home: { label: "Home", icon: <HomeIcon /> },
  search: { label: "Search", icon: <SearchIcon /> },
  library: { label: "Library", icon: <LibraryIcon /> },
  books: { label: "Audiobooks", icon: <BookIcon /> },
};

function Listening({ isExpired, recentIds, accent, setAccent, signIn, signOut }: ListeningProps) {
  const nav = useNav();
  const { message, say } = useMessage();
  const library = useLibrary();
  const personal = usePersonal(say);
  const saved = useSaved(say);
  const update = useUpdate(say);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [sheet, setSheet] = useState<ReactNode>(null);
  const [isPlayerOpen, setPlayerOpen] = useState(false);

  const albums = useMemo(() => library.albums ?? [], [library.albums]);
  const songs = useMemo(() => new Map(albums.flatMap((album) => album.tracks.map((track) => [track.id, { album, track }] as const))), [albums]);
  const owned = useMemo(() => ownedLookup(albums), [albums]);

  // The queue keeps songs as they were when added, so show any names found or corrected since.
  const latest = useCallback((song: Song): Song => songs.get(song.track.id) ?? song, [songs]);
  const player = usePhonePlayer(latest);
  const recent = useRecent(recentIds, player.song?.album ?? null, albums);

  // What was kept on the phone is shown first, then checked against the website.
  const { reload, scope } = library;
  const reloadPersonal = useRef(personal.reload);
  reloadPersonal.current = personal.reload;
  useEffect(() => {
    if (wasKept(scope === "all" ? "/api/library?scope=all" : "/api/library")) void reload(false);
  }, [scope, reload]);
  useEffect(() => {
    if (wasKept("/api/me")) reloadPersonal.current();
    const loadProfile = () => request<UserProfile>("/api/profile").then(setProfile, () => {});
    void loadProfile().then(() => {
      if (wasKept("/api/profile")) void loadProfile();
    });
  }, []);

  // Android's back button closes whatever is on top, and leaves the app from the first screen.
  const goBack = useRef(() => {});
  goBack.current = () => {
    if (sheet) setSheet(null);
    else if (isPlayerOpen) setPlayerOpen(false);
    else if (nav.stacks[nav.tab].length > 1) nav.back();
    else if (nav.tab !== "home") nav.show("home");
    else void native.leave();
  };
  useEffect(() => listen(native.addListener("back", () => goBack.current())), []);

  const { getBookProgress } = personal;
  const { places } = player;
  const placeOf = useCallback(
    (albumId: string) => {
      const here = places[albumId] ?? null;
      const elsewhere = getBookProgress(albumId);
      return here && elsewhere ? (here.updatedAt >= elsewhere.updatedAt ? here : elsewhere) : (here ?? elsewhere);
    },
    [places, getBookProgress],
  );

  const shared: Shared = {
    nav,
    albums,
    songs,
    owned,
    library,
    personal,
    player,
    saved,
    profile,
    update,
    accent,
    setAccent,
    recent,
    placeOf,
    say,
    showSheet: setSheet,
    signIn,
    signOut,
  };
  const isCovered = sheet !== null;

  return (
    <SharedContext value={shared}>
      <div className={`browse${player.song ? " has-mini" : ""}`} inert={isCovered || isPlayerOpen}>
        {isExpired ? (
          <div className="banner" role="alert">
            <span>Your sign-in has run out. Saved music still plays.</span>
            <button type="button" className="capsule small" onClick={signIn}>Sign in</button>
          </div>
        ) : (
          library.error && (
            <div className="banner" role="alert">
              <span>{library.error}</span>
              <button type="button" className="plain" onClick={() => void library.reload(false)}>Try again</button>
            </div>
          )
        )}
        <main>
          {library.albums === null && library.loading ? (
            <Loading>Loading your library…</Loading>
          ) : (
            TABS.map((tab) => (
              <Stack key={tab} entries={nav.stacks[tab]} hidden={tab !== nav.tab} onBack={nav.back}>
                {({ route }) => (
                  <>
                    {!LIT.has(route.page) && <Halo color={ACCENTS[accent]} />}
                    <Screen route={route} />
                  </>
                )}
              </Stack>
            ))
          )}
        </main>
        <nav className="tabs" aria-label="Main">
          {TABS.map((tab) => (
            <button key={tab} type="button" aria-current={tab === nav.tab ? "page" : undefined} onClick={() => nav.show(tab)}>
              {LABELS[tab].icon}
              {LABELS[tab].label}
            </button>
          ))}
        </nav>
      </div>
      <div className="overlay" inert={isCovered}>
        <NowPlaying isOpen={isPlayerOpen} onOpen={setPlayerOpen} />
      </div>
      <SheetHost sheet={sheet} onClose={() => setSheet(null)} />
      <p className={`toast${message ? " shown" : ""}`} role="status">{message}</p>
    </SharedContext>
  );
}

/** Screens lit by a cover instead of the chosen colour. */
const LIT = new Set<Route["page"]>(["album", "catalogue-album", "catalogue-book", "free-album"]);

function Screen({ route }: { route: Route }) {
  switch (route.page) {
    case "home": return <Home />;
    case "search": return <Search />;
    case "library": return <Library />;
    case "books": return <Books />;
    case "albums": return <Albums />;
    case "artists": return <Artists />;
    case "artist": return <Artist name={route.name} />;
    case "album": return <AlbumScreen id={route.id} />;
    case "read": return <ReadScreen id={route.id} />;
    case "liked": return <Liked />;
    case "playlist": return <PlaylistScreen id={route.id} />;
    case "wishlist": return <Wishlist />;
    case "saved": return <SavedScreen />;
    case "stats": return <StatsScreen />;
    case "settings": return <Settings />;
    case "catalogue-artist": return <CatalogueArtist id={route.id} />;
    case "catalogue-album": return <CatalogueAlbum id={route.id} />;
    case "catalogue-book": return <CatalogueBook book={route.book} />;
    case "free-album": return <FreeAlbum site={route.site} id={route.id} />;
  }
}

const MAX_RECENT = 24;

/** Albums played lately, newest first. */
function useRecent(earlier: string[], playing: Album | null, albums: Album[]): Album[] {
  const [ids, setIds] = useState(earlier);
  const id = playing?.id;
  useEffect(() => {
    if (id) setIds((now) => (now[0] === id ? now : [id, ...now.filter((other) => other !== id)].slice(0, MAX_RECENT)));
  }, [id]);
  useEffect(() => {
    if (ids !== earlier) void native.write({ key: "recent", value: JSON.stringify(ids) });
  }, [ids, earlier]);
  return useMemo(() => {
    const byId = new Map(albums.map((album) => [album.id, album]));
    return ids.flatMap((other) => byId.get(other) ?? []);
  }, [ids, albums]);
}

/** A short message that clears itself. */
function useMessage() {
  const [message, setMessage] = useState("");
  const timer = useRef(0);
  const say = useCallback((text: string) => {
    setMessage(text);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMessage(""), 4000);
  }, []);
  return { message, say };
}
