import { useMemo, type ReactNode } from "react";
import type { Album, CatalogAlbum } from "../../shared/types";
import { ownedAlbum } from "../../web/owned";
import { artistsOf } from "../../web/search";
import { useLoaded } from "../../web/useLoaded";
import { shuffled } from "../../web/useQueue";
import { useShared } from "../context";
import { DiscIcon, HeartFullIcon, ListIcon, PlayIcon } from "../icons";
import { Logo } from "../../web/Logo";
import { TabActions, UpdateNotice } from "../parts";
import type { Route } from "../routes";
import { AlbumTile, Done, heard, SongList, usePlayAlbum } from "../songs";
import { Cover, Empty, Ribbons, Round, Section, TabHeader } from "../ui";
import { usePullToRefresh } from "../usePullToRefresh";
import { placeLabel, useBooks } from "./Books";

export function Home() {
  const { albums, library, nav, owned, personal, player, recent, songs } = useShared();
  const ptr = usePullToRefresh(() => library.reload(true));
  const music = useMemo(() => albums.filter((album) => album.kind !== "audiobook"), [albums]);
  const { reading } = useBooks();
  const playlists = personal.playlists ?? [];
  const liked = (personal.favourites ?? []).flatMap((id) => songs.get(id) ?? []);
  // A different handful each day, so the library doesn't always look the same.
  const today = new Date().toDateString();
  const picks = useMemo(() => forToday(music, today).slice(0, 9), [music, today]);
  const artists = useMemo(() => forToday(artistsOf(music), today).slice(0, 12), [music, today]);
  const seedArtist = artists[0] ?? null;
  const related = useLoaded<{ seed: string; albums: CatalogAlbum[] }>(
    seedArtist ? `/api/discover/related?artist=${encodeURIComponent(seedArtist)}` : null,
    "",
  );
  const moreLike = useMemo(
    () => (related.data?.albums ?? []).filter((a) => !ownedAlbum(owned, a)).slice(0, 10),
    [related.data, owned],
  );

  return (
    <div className="page" data-scroll {...ptr.bind}>
      {(ptr.pull > 12 || ptr.refreshing) && (
        <div className="ptr" style={{ height: ptr.refreshing ? 36 : Math.min(44, ptr.pull * 0.6) }}>
          {ptr.refreshing ? "Refreshing…" : ptr.ready ? "Release to refresh" : "Pull to refresh"}
        </div>
      )}
      <TabHeader title="Sone">
        <TabActions />
      </TabHeader>
      <UpdateNotice />
      <div className="shortcuts">
        <Shortcut label="Liked" hue={332} icon={<HeartFullIcon />} to={{ page: "liked" }} />
        <Shortcut label="Albums" hue={262} icon={<DiscIcon />} to={{ page: "albums" }} />
        <Shortcut label="Playlists" hue={174} icon={<ListIcon />} onOpen={() => nav.show("library")} />
      </div>

      {library.albums?.length === 0 && (
        <Empty title="Your library is empty">
          <p>Albums and audiobooks saved to TorBox show up here. Pull down or tap refresh to load anything new.</p>
        </Empty>
      )}

      {reading.length > 0 && (
        <Section title="Keep listening" onMore={() => nav.show("books")}>
          <ul className="shelf wide">
            {reading.slice(0, 6).map(({ book, place }) => (
              <li key={book.id}>
                <Resume book={book} detail={placeLabel(book, place)} done={heard(book, place)} />
              </li>
            ))}
          </ul>
        </Section>
      )}

      {recent.length > 0 && (
        <Section title="Played lately">
          <Shelf albums={recent.slice(0, 12)} />
        </Section>
      )}

      {picks.length > 0 && (
        <Section title="From your library" onMore={() => nav.go({ page: "albums" })}>
          <Shelf albums={picks} />
        </Section>
      )}

      {seedArtist && moreLike.length > 0 && (
        <Section title={`More like ${seedArtist}`}>
          <ul className="shelf">
            {moreLike.map((album) => (
              <li key={album.id}>
                <button
                  type="button"
                  className="tile"
                  onClick={() => nav.go({ page: "catalogue-album", id: album.id })}
                >
                  <Cover album={{ ...album, artUrls: [album.artUrl] }} />
                  <strong>{album.title}</strong>
                  <span>{album.artist ?? album.year ?? ""}</span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {playlists.length > 0 && (
        <Section title="Playlists" onMore={() => nav.show("library")}>
          <ul className="shelf">
            {playlists.map((playlist) => (
              <li key={playlist.id}>
                <button type="button" className="tile" onClick={() => nav.go({ page: "playlist", id: playlist.id })}>
                  <PlaylistCover albums={playlist.trackIds.flatMap((id) => songs.get(id)?.album ?? [])} name={playlist.name} />
                  <strong>{playlist.name}</strong>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {artists.length > 0 && (
        <Section title="Artists" onMore={() => nav.go({ page: "artists" })}>
          <ul className="shelf">
            {artists.map((name) => (
              <li key={name}>
                <button type="button" className="tile round-tile" onClick={() => nav.go({ page: "artist", name })}>
                  <Cover album={music.find((album) => album.artist === name)!} />
                  <strong>{name}</strong>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {liked.length > 0 && (
        <Section title="Liked songs" onMore={() => nav.go({ page: "liked" })}>
          <SongList songs={liked.slice(0, 5)} source="liked" />
        </Section>
      )}
      {!player.song && albums.length > 0 && <footer className="signature"><Logo /></footer>}
    </div>
  );
}

function Shelf({ albums }: { albums: Album[] }) {
  return (
    <ul className="shelf">
      {albums.map((album) => (
        <li key={album.id}>
          <AlbumTile album={album} />
        </li>
      ))}
    </ul>
  );
}

function Shortcut({ label, hue, icon, to, onOpen }: { label: string; hue: number; icon: ReactNode; to?: Route; onOpen?(): void }) {
  const { nav } = useShared();
  return (
    <button type="button" className="shortcut" onClick={() => (to ? nav.go(to) : onOpen?.())}>
      <Ribbons hue={hue} wide />
      {icon}
      <strong>{label}</strong>
    </button>
  );
}

/** An audiobook that's been started, with a button to carry on. */
export function Resume({ book, detail, done }: { book: Album; detail: string; done: number }) {
  const { nav, player } = useShared();
  const playAlbum = usePlayAlbum();
  const isCurrent = player.song?.album.id === book.id;
  return (
    <div className="resume">
      <button type="button" className="resume-main" onClick={() => nav.go({ page: "album", id: book.id })}>
        <Cover album={book} />
        <span className="song-text">
          <strong>{book.title}</strong>
          <span>{book.artist ?? "Audiobook"}</span>
          <span className="resume-place">{isCurrent && player.playing ? "Playing now" : detail}</span>
          <Done share={done} />
        </span>
      </button>
      {!(isCurrent && player.playing) && (
        <Round label={`Carry on with ${book.title}`} className="filled" onClick={() => playAlbum(book)}>
          <PlayIcon />
        </Round>
      )}
    </div>
  );
}

/** Four covers from a playlist, or one when that's all there is. */
export function PlaylistCover({ albums, name }: { albums: Album[]; name: string }) {
  const different = [...new Map(albums.map((album) => [album.id, album])).values()];
  if (different.length < 4) {
    return <Cover album={different[0] ?? { title: name, artist: null, artUrls: [] }} />;
  }
  return (
    <span className="mosaic">
      {different.slice(0, 4).map((album) => (
        <Cover key={album.id} album={album} />
      ))}
    </span>
  );
}

const orders = new Map<string, Map<unknown, number>>();

/** Shuffles a list the same way all day. */
function forToday<T extends string | Album>(items: T[], day: string): T[] {
  const nameOf = (item: T) => (typeof item === "string" ? item : item.id);
  let order = orders.get(day);
  if (!order) orders.set(day, (order = new Map()));
  for (const item of shuffled(items)) if (!order.has(nameOf(item))) order.set(nameOf(item), order.size);
  return items.toSorted((a, b) => order.get(nameOf(a))! - order.get(nameOf(b))!);
}
