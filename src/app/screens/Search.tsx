import { useDeferredValue, useEffect, useMemo, useState } from "react";
import type { AddDownloadResult, CatalogAlbum, CatalogBook, DiscoverSearchResult, EasynewsRelease, FreeSearchResult, TorrentRelease } from "../../shared/types";
import { SITE_NAMES } from "../../shared/sites";
import { search } from "../../web/search";
import { messageFrom, request } from "../../web/useLibrary";
import { useLoaded } from "../../web/useLoaded";
import { ownedAlbum } from "../../web/owned";
import { useShared } from "../context";
import { ArtistIcon, BookIcon, CloseIcon, DiscIcon, HeartIcon, SearchIcon, WishFullIcon, WishIcon } from "../icons";
import { AlbumTile, SongList } from "../songs";
import { Cover, count, Empty, Loading, Round, Row, Section, Segments, TabHeader, tap } from "../ui";

type Where = "library" | "catalogue" | "books" | "free";
const PLACES = [
  { value: "library", label: "Library" },
  { value: "catalogue", label: "Music" },
  { value: "books", label: "Books" },
  { value: "free", label: "Free" },
] as const;

const PLACEHOLDERS: Record<Where, string> = {
  library: "Songs, albums, artists, audiobooks",
  catalogue: "Any artist, album or song",
  books: "Audiobook title or author",
  free: "Artist, venue or city",
};

export function Search() {
  const [text, setText] = useState("");
  const [where, setWhere] = useState<Where>("library");
  const query = text.trim();
  const settled = useSettled(query);

  return (
    <div className="page" data-scroll>
      <TabHeader title="Search" />
      <form className="search" role="search" onSubmit={(event) => {
        event.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur();
      }}>
        <SearchIcon />
        <input
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder={PLACEHOLDERS[where]}
          aria-label={PLACEHOLDERS[where]}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        {text && (
          <Round label="Clear" onClick={() => setText("")}>
            <CloseIcon />
          </Round>
        )}
      </form>
      <Segments label="Where to look" options={PLACES} value={where} onChange={setWhere} />
      {where === "library" && <InLibrary query={query} onLookEverywhere={() => setWhere("catalogue")} />}
      {where === "catalogue" && <InCatalogue query={settled} />}
      {where === "books" && <InAudiobooks query={settled} onPick={(q) => setText(q)} />}
      {where === "free" && <InFree query={settled} />}
    </div>
  );
}

/** Waits for a pause in typing before asking the website. */
function useSettled(query: string): string {
  const [settled, setSettled] = useState(query);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(query), 350);
    return () => clearTimeout(timer);
  }, [query]);
  return settled;
}

function InLibrary({ query, onLookEverywhere }: { query: string; onLookEverywhere(): void }) {
  const { albums, nav } = useShared();
  const wanted = useDeferredValue(query);
  const found = useMemo(() => (wanted ? search(albums, wanted) : null), [albums, wanted]);

  if (!found) {
    return (
      <div className="lines">
        <Row icon={<DiscIcon />} title="Albums" arrow onClick={() => nav.go({ page: "albums" })} />
        <Row icon={<ArtistIcon />} title="Artists" arrow onClick={() => nav.go({ page: "artists" })} />
        <Row icon={<BookIcon />} title="Audiobooks" arrow onClick={() => nav.show("books")} />
        <Row icon={<HeartIcon />} title="Liked songs" arrow onClick={() => nav.go({ page: "liked" })} />
        <Row icon={<WishIcon />} title="Wishlist" arrow onClick={() => nav.go({ page: "wishlist" })} />
      </div>
    );
  }
  const { artists, songs } = found;
  const music = found.albums.filter((album) => album.kind !== "audiobook");
  const books = found.albums.filter((album) => album.kind === "audiobook");
  if (!artists.length && !songs.length && !found.albums.length) {
    return (
      <Empty title={`Nothing in your library matches “${wanted}”`}>
        <button type="button" className="capsule quiet" onClick={onLookEverywhere}>Look everywhere</button>
      </Empty>
    );
  }
  return (
    <>
      {artists.length > 0 && (
        <Section title="Artists">
          <div className="lines">
            {artists.slice(0, 5).map((name) => (
              <Row key={name} icon={<ArtistIcon />} title={name} arrow onClick={() => nav.go({ page: "artist", name })} />
            ))}
          </div>
        </Section>
      )}
      {music.length > 0 && <Found title="Albums" albums={music} />}
      {books.length > 0 && <Found title="Audiobooks" albums={books} />}
      {songs.length > 0 && (
        <Section title="Songs">
          <SongList songs={songs} source={`search/${wanted}`} />
        </Section>
      )}
    </>
  );
}

function Found({ title, albums }: { title: string; albums: Parameters<typeof AlbumTile>[0]["album"][] }) {
  return (
    <Section title={title}>
      <ul className="shelf">
        {albums.slice(0, 20).map((album) => (
          <li key={album.id}>
            <AlbumTile album={album} />
          </li>
        ))}
      </ul>
    </Section>
  );
}

function InCatalogue({ query }: { query: string }) {
  const { nav } = useShared();
  const { data, error, loading } = useLoaded<DiscoverSearchResult>(
    query ? `/api/discover/search?q=${encodeURIComponent(query)}&type=all` : null,
    "Couldn't search.",
  );
  if (!query) {
    return (
      <Empty title="Look up anything">
        <p>See what an artist has made, and keep the albums you'd like on your wishlist. Ones you already have play from here.</p>
      </Empty>
    );
  }
  if (loading) return <Loading>Searching…</Loading>;
  if (!data) return <p className="problem" role="alert">{error}</p>;
  const tracks = data.tracks ?? [];
  if (!data.albums.length && !data.artists.length && !tracks.length) return <Empty title={`Nothing matches “${query}”`} />;
  return (
    <>
      {data.artists.length > 0 && (
        <Section title="Artists">
          <div className="lines">
            {data.artists.slice(0, 5).map((artist) => (
              <Row
                key={artist.id}
                icon={<ArtistIcon />}
                title={artist.name}
                detail={[artist.disambiguation, artist.country].filter(Boolean).join(", ")}
                arrow
                onClick={() => nav.go({ page: "catalogue-artist", id: artist.id })}
              />
            ))}
          </div>
        </Section>
      )}
      {data.albums.length > 0 && (
        <Section title="Albums">
          <CatalogueGrid albums={data.albums} />
        </Section>
      )}
      {tracks.length > 0 && (
        <Section title="Songs">
          <div className="lines covers">
            {tracks.slice(0, 10).map((track) => (
              <Row
                key={track.id}
                icon={<Cover album={{ title: track.album, artist: track.artist, artUrls: [track.artUrl] }} />}
                title={track.title}
                detail={`${track.artist}, ${track.album}`}
                disabled={!track.albumId}
                onClick={() => nav.go({ page: "catalogue-album", id: track.albumId! })}
              />
            ))}
          </div>
        </Section>
      )}
    </>
  );
}

/** Albums from the catalogue. Ones already in the library open there. */
export function CatalogueGrid({ albums, byOneArtist }: { albums: CatalogAlbum[]; byOneArtist?: boolean }) {
  const { nav, owned } = useShared();
  return (
    <ul className="grid">
      {albums.map((album) => {
        const mine = ownedAlbum(owned, album);
        return (
          <li key={album.id} className="catalogue-item">
            <button type="button" className="tile" onClick={() => nav.go(mine ? { page: "album", id: mine.id } : { page: "catalogue-album", id: album.id })}>
              <Cover album={{ ...album, artUrls: [album.artUrl] }} />
              <strong>{album.title}</strong>
              <span>{[album.year, byOneArtist ? null : album.artist].filter(Boolean).join(", ")}</span>
            </button>
            {mine ? <span className="have">In library</span> : <WishButton album={album} />}
          </li>
        );
      })}
    </ul>
  );
}

export function WishButton({ album, className = "on-cover" }: { album: CatalogAlbum; className?: string }) {
  const { personal } = useShared();
  const isWished = personal.wishlist?.some((wish) => wish.id === album.id) ?? false;
  return (
    <Round
      label={`Wishlist ${album.title}`}
      on={isWished}
      className={className}
      disabled={!personal.wishlist}
      onClick={() => {
        tap();
        void personal.toggleWish(album);
      }}
    >
      {isWished ? <WishFullIcon /> : <WishIcon />}
    </Round>
  );
}

function InFree({ query }: { query: string }) {
  const { albums, nav } = useShared();
  const { data, error, loading } = useLoaded<FreeSearchResult>(
    query ? `/api/free?q=${encodeURIComponent(query)}` : null,
    "Couldn't search for free music.",
  );
  if (!query) {
    return (
      <Empty title="Music anyone can listen to">
        <p>Live shows from the Internet Archive and albums from Jamendo, from artists who let anyone play them.</p>
      </Empty>
    );
  }
  if (loading) return <Loading>Searching…</Loading>;
  if (!data) return <p className="problem" role="alert">{error}</p>;
  const failed = (["archive", "jamendo"] as const).filter((site) => data.sites[site] === "error");
  const have = new Set(albums.map((album) => album.id));
  return (
    <Section title={data.albums.length ? count(data.albums.length, "recording") : `Nothing matches “${query}”`}>
      {failed.length > 0 && <p className="note">{failed.map((site) => `${SITE_NAMES[site]} isn't responding.`).join(" ")}</p>}
      <div className="lines covers">
        {data.albums.map((album) => (
          <Row
            key={`${album.site}-${album.id}`}
            icon={<Cover album={{ ...album, artUrls: album.artUrl ? [album.artUrl] : [] }} />}
            title={album.title}
            detail={[album.artist, album.detail ?? album.year].filter(Boolean).join(", ")}
            value={have.has(`${album.site}-${album.id}`) ? "In library" : undefined}
            onClick={() => nav.go({ page: "free-album", site: album.site, id: album.id })}
          />
        ))}
      </div>
    </Section>
  );
}

interface AudiobookSearchResponse {
  query: string;
  books: CatalogBook[];
  torrents: TorrentRelease[];
  easynews: EasynewsRelease[];
}

function InAudiobooks({ query, onPick }: { query: string; onPick(q: string): void }) {
  const { library, say } = useShared();
  const { data, error, loading } = useLoaded<AudiobookSearchResponse>(
    query ? `/api/audiobooks/search?q=${encodeURIComponent(query)}` : null,
    "Couldn't search audiobooks.",
  );
  const [adding, setAdding] = useState<Record<string, boolean>>({});
  const [added, setAdded] = useState<Record<string, boolean>>({});

  if (!query) {
    return (
      <Empty title="Find an audiobook">
        <p>Search by title or author to add M4B or MP3 audiobooks straight to your TorBox library.</p>
      </Empty>
    );
  }
  if (loading) return <Loading>Searching audiobooks…</Loading>;
  if (!data) return <p className="problem" role="alert">{error}</p>;
  if (!data.books.length && !data.torrents.length) return <Empty title={`No audiobooks match “${query}”`} />;

  async function addBook(release: TorrentRelease) {
    if (!release.magnet || adding[release.id] || added[release.id]) return;
    setAdding((s) => ({ ...s, [release.id]: true }));
    try {
      const res = await request<AddDownloadResult>("/api/torbox/add", "POST", {
        type: "torrent",
        magnet: release.magnet,
        name: release.title,
      });
      setAdded((s) => ({ ...s, [release.id]: true }));
      say(res.detail || "Added audiobook to TorBox.");
      void library.reload(true);
    } catch (cause) {
      say(messageFrom(cause, "Couldn't add audiobook."));
    } finally {
      setAdding((s) => ({ ...s, [release.id]: false }));
    }
  }

  return (
    <>
      {data.books.length > 0 && (
        <Section title="Books">
          <ul className="grid">
            {data.books.slice(0, 8).map((book) => (
              <li key={book.id}>
                <button
                  type="button"
                  className="tile"
                  onClick={() => onPick([book.author, book.title].filter(Boolean).join(" "))}
                >
                  <Cover album={{ title: book.title, artist: book.author, artUrls: book.artUrl ? [book.artUrl] : [] }} />
                  <strong>{book.title}</strong>
                  <span>{[book.author, book.year].filter(Boolean).join(", ") || "Audiobook"}</span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {data.torrents.length > 0 && (
        <Section title={`TorBox releases (${data.torrents.length})`}>
          <div className="lines">
            {data.torrents.slice(0, 12).map((release) => {
              const isAdded = Boolean(added[release.id]);
              const isAdding = Boolean(adding[release.id]);
              return (
                <Row
                  key={release.id}
                  icon={<BookIcon />}
                  title={release.title}
                  detail={[release.cached ? "Instant" : null, release.format, `${release.seeders} seeders`].filter(Boolean).join(" · ")}
                  value={isAdded ? "Added" : isAdding ? "Adding…" : "Add"}
                  disabled={!release.magnet || isAdded || isAdding}
                  onClick={() => {
                    tap();
                    void addBook(release);
                  }}
                />
              );
            })}
          </div>
        </Section>
      )}
    </>
  );
}
