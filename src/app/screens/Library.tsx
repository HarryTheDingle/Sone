import { useMemo, useState } from "react";
import type { Playlist } from "../../shared/personal";
import type { Album } from "../../shared/types";
import { artistsOf } from "../../web/search";
import type { Song } from "../../web/useQueue";
import { useShared } from "../context";
import { ArtistIcon, ChartIcon, CloseIcon, DiscIcon, EditIcon, HeartFullIcon, PhoneIcon, PlusIcon, TrashIcon, WishIcon } from "../icons";
import { NewPlaylistSheet } from "../menus";
import { TabActions } from "../parts";
import { moved, Reorder } from "../Reorder";
import { FormSheet } from "../Sheet";
import { AlbumTile, PlayBar, SongList } from "../songs";
import { sizeOf } from "../useSaved";
import { usePullToRefresh } from "../usePullToRefresh";
import { BackHeader, Cover, count, Empty, Loading, Round, Row, Section, Segments, TabHeader } from "../ui";
import { PlaylistCover } from "./Home";
import { CatalogueGrid } from "./Search";

const pick = (songs: Map<string, Song>, ids: string[]) => ids.flatMap((id) => songs.get(id) ?? []);

export function Library() {
  const { albums, library, nav, personal, saved, showSheet, songs } = useShared();
  const ptr = usePullToRefresh(() => library.reload(true));
  const music = albums.filter((album) => album.kind !== "audiobook");
  const savedCount = Object.keys(saved.files).length;
  return (
    <div className="page" data-scroll {...ptr.bind}>
      {(ptr.pull > 12 || ptr.refreshing) && (
        <div className="ptr" style={{ height: ptr.refreshing ? 36 : Math.min(44, ptr.pull * 0.6) }}>
          {ptr.refreshing ? "Refreshing…" : ptr.ready ? "Release to refresh" : "Pull to refresh"}
        </div>
      )}
      <TabHeader title="Library">
        <TabActions />
      </TabHeader>
      <div className="lines">
        <Row icon={<HeartFullIcon />} title="Liked songs" value={personal.favourites && pick(songs, personal.favourites).length} arrow onClick={() => nav.go({ page: "liked" })} />
        <Row icon={<DiscIcon />} title="Albums" value={music.length} arrow onClick={() => nav.go({ page: "albums" })} />
        <Row icon={<ArtistIcon />} title="Artists" value={artistsOf(music).length} arrow onClick={() => nav.go({ page: "artists" })} />
        <Row icon={<PhoneIcon />} title="On this phone" value={savedCount || undefined} arrow onClick={() => nav.go({ page: "saved" })} />
        <Row icon={<WishIcon />} title="Wishlist" value={personal.wishlist?.length || undefined} arrow onClick={() => nav.go({ page: "wishlist" })} />
        <Row icon={<ChartIcon />} title="Your listening" arrow onClick={() => nav.go({ page: "stats" })} />
      </div>
      <Section title="Playlists">
        <div className="lines covers">
          <Row
            icon={<span className="new-cover"><PlusIcon /></span>}
            title="New playlist"
            disabled={!personal.playlists}
            onClick={() => showSheet(<NewPlaylistSheet onCreated={(playlist) => nav.go({ page: "playlist", id: playlist.id })} />)}
          />
          {personal.playlists?.map((playlist) => {
            const list = pick(songs, playlist.trackIds);
            return (
              <Row
                key={playlist.id}
                icon={<PlaylistCover albums={list.map((song) => song.album)} name={playlist.name} />}
                title={playlist.name}
                detail={count(list.length, "song")}
                onClick={() => nav.go({ page: "playlist", id: playlist.id })}
              />
            );
          })}
        </div>
        {!personal.playlists && <NotLoaded />}
      </Section>
    </div>
  );
}

/** Stands in for a list until the person's own music has loaded. */
export function NotLoaded() {
  const { personal } = useShared();
  if (!personal.error) return <Loading />;
  return (
    <div className="problem" role="alert">
      <p>{personal.error}</p>
      <button type="button" className="plain" onClick={personal.reload}>Try again</button>
    </div>
  );
}

const SORTS = [
  { value: "artist", label: "By artist" },
  { value: "title", label: "By title" },
  { value: "year", label: "Newest first" },
] as const;

export function Albums() {
  const { albums, library } = useShared();
  const [sort, setSort] = useState<(typeof SORTS)[number]["value"]>("artist");
  const music = useMemo(() => {
    const all = albums.filter((album) => album.kind !== "audiobook");
    if (sort === "title") return all.toSorted((a, b) => a.title.localeCompare(b.title, "en", { sensitivity: "base", numeric: true }));
    if (sort === "year") return all.toSorted((a, b) => (b.year ?? 0) - (a.year ?? 0));
    return all;
  }, [albums, sort]);
  const songs = music.flatMap((album) => album.tracks.map((track) => ({ album, track })));
  return (
    <div className="page" data-scroll>
      <BackHeader title="Albums" big />
      {music.length === 0 ? library.albums && <Empty title="No albums yet" /> : (
        <>
          <PlayBar songs={songs} source="albums" />
          <Segments label="Order" options={SORTS} value={sort} onChange={setSort} />
          <ul className="grid">
            {music.map((album) => (
              <li key={album.id}>
                <AlbumTile album={album} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export function Artists() {
  const { albums, library, nav } = useShared();
  const artists = useMemo(() => {
    const music = albums.filter((album) => album.kind !== "audiobook");
    return artistsOf(music).map((name) => ({ name, albums: music.filter((album) => album.artist === name) }));
  }, [albums]);
  return (
    <div className="page" data-scroll>
      <BackHeader title="Artists" big />
      {library.albums && artists.length === 0 && <Empty title="No artists yet" />}
      <div className="lines covers round-covers">
        {artists.map((artist) => (
          <Row
            key={artist.name}
            icon={<Cover album={artist.albums[0]!} />}
            title={artist.name}
            detail={count(artist.albums.length, "album")}
            arrow
            onClick={() => nav.go({ page: "artist", name: artist.name })}
          />
        ))}
      </div>
    </div>
  );
}

export function Artist({ name }: { name: string }) {
  const { albums } = useShared();
  const theirs = albums.filter((album) => album.artist === name);
  const books = theirs.filter((album) => album.kind === "audiobook");
  const music = theirs.filter((album) => album.kind !== "audiobook");
  const songs = music.flatMap((album) => album.tracks.map((track) => ({ album, track })));
  return (
    <div className="page" data-scroll>
      <BackHeader title={name} big />
      {theirs.length === 0 && <Empty title="Nothing by this artist now"><p>Their name may have been corrected.</p></Empty>}
      <PlayBar songs={songs} source={`artist/${name}`} />
      {music.length > 0 && <Grid title={count(music.length, "album")} albums={music} />}
      {books.length > 0 && <Grid title={count(books.length, "audiobook")} albums={books} />}
    </div>
  );
}

function Grid({ title, albums }: { title: string; albums: Album[] }) {
  return (
    <Section title={title}>
      <ul className="grid">
        {albums.map((album) => (
          <li key={album.id}>
            <AlbumTile album={album} detail={album.year ? String(album.year) : ""} />
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function Liked() {
  const { personal, songs } = useShared();
  const liked = pick(songs, personal.favourites ?? []);
  return (
    <div className="page" data-scroll>
      <BackHeader title="Liked songs" big />
      {!personal.favourites ? <NotLoaded /> : liked.length === 0 && <Empty title="Nothing liked yet"><p>Tap the heart beside a song to keep it here.</p></Empty>}
      <PlayBar songs={liked} source="liked" />
      <SongList songs={liked} source="liked" />
    </div>
  );
}

export function PlaylistScreen({ id }: { id: string }) {
  const { personal, showSheet, songs } = useShared();
  const playlist = personal.playlists?.find((other) => other.id === id);
  if (!playlist) {
    return (
      <div className="page" data-scroll>
        <BackHeader title="Playlist" />
        {personal.playlists ? <Empty title="This playlist has been deleted" /> : <NotLoaded />}
      </div>
    );
  }
  const list = pick(songs, playlist.trackIds);
  const missing = playlist.trackIds.length - list.length;
  const source = `playlist/${id}`;
  return (
    <div className="page" data-scroll>
      <BackHeader title={playlist.name}>
        <Round label="Edit this playlist" aria-haspopup="dialog" onClick={() => showSheet(<EditPlaylistSheet playlist={playlist} />)}>
          <EditIcon />
        </Round>
      </BackHeader>
      <div className="hero">
        <PlaylistCover albums={list.map((song) => song.album)} name={playlist.name} />
        <h1>{playlist.name}</h1>
        <p className="hero-detail">{count(list.length, "song")}</p>
      </div>
      {playlist.trackIds.length === 0 && <Empty title="No songs yet"><p>Open the menu beside any song and choose “Add to a playlist”.</p></Empty>}
      <PlayBar songs={list} source={source} />
      <SongList songs={list} source={source} />
      {missing > 0 && <p className="note">{count(missing, "song")} in this playlist can't be found in TorBox any more.</p>}
    </div>
  );
}

function EditPlaylistSheet({ playlist }: { playlist: Playlist }) {
  const { nav, personal, showSheet, songs } = useShared();
  const [trackIds, setTrackIds] = useState(playlist.trackIds);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const titleOf = (id: string) => songs.get(id)?.track.title ?? "Missing song";

  async function save(form: FormData) {
    setBusy(true);
    const done = await personal.savePlaylist({ id: playlist.id, name: String(form.get("name")).trim() || playlist.name, trackIds });
    setBusy(false);
    if (done) showSheet(null);
  }

  async function remove() {
    if (!deleting) return setDeleting(true);
    setBusy(true);
    if (await personal.deletePlaylist(playlist)) {
      showSheet(null);
      nav.back();
    }
    setBusy(false);
  }

  return (
    <FormSheet title="Edit playlist" action="Save" busy={busy} onSubmit={(form) => void save(form)}>
      <div>
        <label className="field">
          Name
          <input name="name" defaultValue={playlist.name} required maxLength={500} autoComplete="off" />
        </label>
        <Reorder items={trackIds} keyOf={(id) => id} nameOf={titleOf} onMove={(from, to) => setTrackIds((ids) => moved(ids, from, to))}>
          {(id) => {
            const song = songs.get(id);
            return (
              <>
                <Round label={`Remove ${titleOf(id)}`} onClick={() => setTrackIds((ids) => ids.filter((other) => other !== id))}>
                  <CloseIcon />
                </Round>
                <span className="song-text">
                  <strong>{titleOf(id)}</strong>
                  <span>{song ? (song.album.artist ?? song.album.title) : "Not in TorBox any more"}</span>
                </span>
              </>
            );
          }}
        </Reorder>
        <Row icon={<TrashIcon />} title={deleting ? "Tap again to delete it for good" : "Delete this playlist"} danger disabled={busy} onClick={() => void remove()} />
      </div>
    </FormSheet>
  );
}

export function Wishlist() {
  const { personal } = useShared();
  return (
    <div className="page" data-scroll>
      <BackHeader title="Wishlist" big />
      {!personal.wishlist ? (
        <NotLoaded />
      ) : personal.wishlist.length === 0 ? (
        <Empty title="Nothing on your wishlist">
          <p>Search “Everything” and tap the bookmark on an album to keep it here. It shows when the album is in your library.</p>
        </Empty>
      ) : (
        <CatalogueGrid albums={personal.wishlist} />
      )}
    </div>
  );
}

export function SavedScreen() {
  const { albums, saved, say } = useShared();
  const here = albums.flatMap((album) => {
    const tracks = [...new Map([album, ...(album.versions ?? [])].flatMap(({ tracks }) => tracks).map((track) => [track.id, track])).values()];
    const ids = tracks.filter((track) => saved.files[track.id]).map((track) => track.id);
    return ids.length ? [{ album, ids, bytes: total(ids) }] : [];
  });
  function total(ids: string[]) {
    return ids.reduce((sum, id) => sum + saved.files[id]!.bytes, 0);
  }
  const known = new Set(here.flatMap(({ ids }) => ids));
  const others = Object.keys(saved.files).filter((id) => !known.has(id));
  const all = Object.keys(saved.files);
  const songs = here.flatMap(({ album }) => [album, ...(album.versions ?? [])].flatMap(({ tracks }) => tracks).filter((track) => saved.files[track.id]).map((track) => ({ album, track })));

  function remove(ids: string[]) {
    saved.remove(ids);
    say("Removed from this phone.");
  }

  return (
    <div className="page" data-scroll>
      <BackHeader title="On this phone" big />
      {all.length === 0 ? (
        <Empty title="Nothing saved yet">
          <p>Open an album or audiobook and press the download button to listen without a connection.</p>
        </Empty>
      ) : (
        <>
          <p className="under-title">{count(all.length, "song")}, {sizeOf(total(all))}</p>
          <PlayBar songs={[...new Map(songs.map((song) => [song.track.id, song])).values()].filter((song) => song.album.kind !== "audiobook")} source="saved" />
          <ul className="saved-list">
            {here.map(({ album, ids, bytes }) => (
              <SavedAlbum key={album.id} album={album} detail={`${count(ids.length, album.kind === "audiobook" ? "part" : "song")}, ${sizeOf(bytes)}`} onRemove={() => remove(ids)} />
            ))}
          </ul>
          {others.length > 0 && (
            <div className="lines">
              <Row
                icon={<TrashIcon />}
                title={`Remove ${count(others.length, "other song")}`}
                detail={`${sizeOf(total(others))} from albums that aren't in your library now`}
                onClick={() => remove(others)}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}

function SavedAlbum({ album, detail, onRemove }: { album: Album; detail: string; onRemove(): void }) {
  const { nav } = useShared();
  return (
    <li className="song">
      <button type="button" className="song-main" onClick={() => nav.go({ page: "album", id: album.id })}>
        <Cover album={album} />
        <span className="song-text">
          <strong>{album.title}</strong>
          <span>{detail}</span>
        </span>
      </button>
      <Round label={`Remove ${album.title} from this phone`} onClick={onRemove}>
        <TrashIcon />
      </Round>
    </li>
  );
}
