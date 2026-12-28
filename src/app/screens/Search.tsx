import { useDeferredValue, useEffect, useMemo, useState } from "react";
import type {
  CatalogAlbum,
  CatalogBook,
  DiscoverSearchResult,
  EasynewsRelease,
  FreeSearchResult,
  TorrentRelease,
} from "../../shared/types";
import { SITE_NAMES } from "../../shared/sites";
import { search } from "../../web/search";
import { useLoaded } from "../../web/useLoaded";
import { ownedAlbum } from "../../web/owned";
import { clearRecentSearches, loadRecentSearches, saveRecentSearch } from "../audiobookPrefs";
import { useShared } from "../context";
import { ArtistIcon, BookIcon, CloseIcon, DiscIcon, HeartIcon, SearchIcon, WishFullIcon, WishIcon } from "../icons";
import { AlbumTile, SongList } from "../songs";
import { Cover, Empty, Loading, Round, Row, Section, TabHeader, tap } from "../ui";

interface AudiobookSearchResponse {
  query: string;
  books: CatalogBook[];
  torrents: TorrentRelease[];
  easynews: EasynewsRelease[];
}

export function Search() {
  const [text, setText] = useState("");
  const [recent, setRecent] = useState<string[]>(() => loadRecentSearches());
  const query = text.trim();
  const settled = useSettled(query);

  useEffect(() => {
    if (settled.length >= 2) {
      setRecent(saveRecentSearch(settled));
    }
  }, [settled]);

  return (
    <div className="page" data-scroll>
      <TabHeader title="Search" />
      <form
        className="search"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          if (query.length >= 2) setRecent(saveRecentSearch(query));
          (document.activeElement as HTMLElement | null)?.blur();
        }}
      >
        <SearchIcon />
        <input
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="Songs, albums, artists, audiobooks"
          aria-label="Search music, audiobooks, and your library"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        {text && (
          <Round label="Clear" onClick={() => setText("")}>
            <CloseIcon />
          </Round>
        )}
      </form>
      <EverywhereResults
        query={query}
        settled={settled}
        recent={recent}
        onPickRecent={(q) => setText(q)}
        onClearRecent={() => {
          clearRecentSearches();
          setRecent([]);
        }}
      />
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

function EverywhereResults({
  query,
  settled,
  recent,
  onPickRecent,
  onClearRecent,
}: {
  query: string;
  settled: string;
  recent: string[];
  onPickRecent(q: string): void;
  onClearRecent(): void;
}) {
  const { albums, nav, owned } = useShared();
  const wanted = useDeferredValue(query);
  const local = useMemo(() => (wanted ? search(albums, wanted) : null), [albums, wanted]);

  const catalogue = useLoaded<DiscoverSearchResult>(
    settled ? `/api/discover/search?q=${encodeURIComponent(settled)}&type=all&availableOnly=1` : null,
    "Couldn't search music.",
  );
  const books = useLoaded<AudiobookSearchResponse>(
    settled ? `/api/audiobooks/search?q=${encodeURIComponent(settled)}&availableOnly=1` : null,
    "Couldn't search audiobooks.",
  );
  const free = useLoaded<FreeSearchResult>(
    settled ? `/api/free?q=${encodeURIComponent(settled)}` : null,
    "Couldn't search free music.",
  );

  const have = useMemo(() => new Set(albums.map((a) => a.id)), [albums]);

  if (!local) {
    return (
      <>
        {recent.length > 0 && (
          <Section title="Recent searches">
            <div className="recent-chips">
              {recent.map((item) => (
                <button
                  key={item}
                  type="button"
                  className="recent-chip"
                  onClick={() => {
                    tap();
                    onPickRecent(item);
                  }}
                >
                  {item}
                </button>
              ))}
              <button
                type="button"
                className="recent-chip clear"
                onClick={() => {
                  tap();
                  onClearRecent();
                }}
              >
                Clear
              </button>
            </div>
          </Section>
        )}
        <div className="lines">
          <Row icon={<DiscIcon />} title="Albums" arrow onClick={() => nav.go({ page: "albums" })} />
          <Row icon={<ArtistIcon />} title="Artists" arrow onClick={() => nav.go({ page: "artists" })} />
          <Row icon={<BookIcon />} title="Audiobooks" arrow onClick={() => nav.show("books")} />
          <Row icon={<HeartIcon />} title="Liked songs" arrow onClick={() => nav.go({ page: "liked" })} />
          <Row icon={<WishIcon />} title="Wishlist" arrow onClick={() => nav.go({ page: "wishlist" })} />
        </div>
      </>
    );
  }

  const localMusic = local.albums.filter((a) => a.kind !== "audiobook");
  const localBooks = local.albums.filter((a) => a.kind === "audiobook");
  const catArtists = catalogue.data?.artists ?? [];
  const catAlbums = catalogue.data?.albums ?? [];
  const catTracks = catalogue.data?.tracks ?? [];
  const foundBooks = books.data?.books ?? [];
  const freeAlbums = free.data?.albums ?? [];

  const anyLocal = local.artists.length > 0 || local.albums.length > 0 || local.songs.length > 0;
  const anyRemote =
    catArtists.length > 0 || catAlbums.length > 0 || catTracks.length > 0 || foundBooks.length > 0 || freeAlbums.length > 0;
  const stillLoading = Boolean(settled) && (catalogue.loading || books.loading);

  return (
    <>
      {local.artists.length > 0 && (
        <Section title="In your library · Artists">
          <div className="lines">
            {local.artists.slice(0, 5).map((name) => (
              <Row key={name} icon={<ArtistIcon />} title={name} arrow onClick={() => nav.go({ page: "artist", name })} />
            ))}
          </div>
        </Section>
      )}
      {localMusic.length > 0 && <Found title="In your library · Albums" albums={localMusic} />}
      {localBooks.length > 0 && <Found title="In your library · Audiobooks" albums={localBooks} />}
      {local.songs.length > 0 && (
        <Section title="In your library · Songs">
          <SongList songs={local.songs.slice(0, 8)} source={`search/${wanted}`} />
        </Section>
      )}

      {stillLoading && !anyRemote && <Loading>Searching everywhere…</Loading>}

      {catTracks.length > 0 && (
        <Section title="Songs">
          <div className="lines covers">
            {catTracks.slice(0, 8).map((track) => (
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

      {catAlbums.length > 0 && (
        <Section title="Albums">
          <CatalogueGrid albums={catAlbums.slice(0, 12)} />
        </Section>
      )}

      {catArtists.length > 0 && (
        <Section title="Artists">
          <div className="lines">
            {catArtists.slice(0, 5).map((artist) => (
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

      {foundBooks.length > 0 && (
        <Section title="Audiobooks">
          <ul className="grid">
            {foundBooks.slice(0, 10).map((book) => {
              const mine = ownedAlbum(owned, { title: book.title, artist: book.author });
              return (
                <li key={book.id} className="catalogue-item">
                  <button
                    type="button"
                    className="tile"
                    onClick={() => nav.go(mine ? { page: "album", id: mine.id } : { page: "catalogue-book", book })}
                  >
                    <Cover album={{ title: book.title, artist: book.author, artUrls: book.artUrl ? [book.artUrl] : [] }} />
                    <strong>{book.title}</strong>
                    <span>{[book.year, book.author].filter(Boolean).join(", ") || "Audiobook"}</span>
                  </button>
                  {mine && <span className="have">In library</span>}
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      {freeAlbums.length > 0 && (
        <Section title="Free music">
          <div className="lines covers">
            {freeAlbums.slice(0, 8).map((album) => (
              <Row
                key={`${album.site}-${album.id}`}
                icon={<Cover album={{ ...album, artUrls: album.artUrl ? [album.artUrl] : [] }} />}
                title={album.title}
                detail={[album.artist, album.detail ?? album.year, SITE_NAMES[album.site]].filter(Boolean).join(", ")}
                value={have.has(`${album.site}-${album.id}`) ? "In library" : undefined}
                onClick={() => nav.go({ page: "free-album", site: album.site, id: album.id })}
              />
            ))}
          </div>
        </Section>
      )}

      {!stillLoading && !anyLocal && !anyRemote && settled === query && <Empty title={`Nothing matches “${query}”`} />}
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

/** Albums from the catalogue. Ones already in the library open there. */
export function CatalogueGrid({ albums, byOneArtist }: { albums: CatalogAlbum[]; byOneArtist?: boolean }) {
  const { nav, owned } = useShared();
  return (
    <ul className="grid">
      {albums.map((album) => {
        const mine = ownedAlbum(owned, album);
        return (
          <li key={album.id} className="catalogue-item">
            <button
              type="button"
              className="tile"
              onClick={() => nav.go(mine ? { page: "album", id: mine.id } : { page: "catalogue-album", id: album.id })}
            >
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
