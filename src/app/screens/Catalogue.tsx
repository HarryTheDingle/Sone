import { useState } from "react";
import type { Album, CatalogAlbum, CatalogAlbumDetail, CatalogArtistDetail, FreeSite } from "../../shared/types";
import { SITE_NAMES } from "../../shared/sites";
import { ownedAlbum } from "../../web/owned";
import { formatTime } from "../../web/useChapters";
import { messageFrom, request } from "../../web/useLibrary";
import { useLoaded } from "../../web/useLoaded";
import { useShared } from "../context";
import { CheckIcon, ExternalIcon, PlusIcon, WishFullIcon, WishIcon } from "../icons";
import { native } from "../native";
import { PlayBar, songCount, SongRow, songsOf } from "../songs";
import { BackHeader, Cover, count, Loading, Section, tap } from "../ui";
import { Tinted, Unlit } from "./AlbumScreen";
import { CatalogueGrid } from "./Search";

export function CatalogueArtist({ id }: { id: string }) {
  const { data, error } = useLoaded<CatalogArtistDetail>(`/api/discover/artists/${encodeURIComponent(id)}`, "Couldn't load this artist.");
  return (
    <div className="page" data-scroll>
      <BackHeader title={data?.artist.name ?? "Artist"} big={Boolean(data)} />
      {!data && !error && <Loading />}
      {error && <p className="problem" role="alert">{error}</p>}
      {data && (
        <>
          <p className="under-title">{[data.artist.disambiguation, data.artist.country, ...data.artist.tags].filter(Boolean).join(", ")}</p>
          <Section title={data.albums.length ? count(data.albums.length, "album") : "No albums listed"}>
            <CatalogueGrid albums={data.albums} byOneArtist />
          </Section>
        </>
      )}
    </div>
  );
}

export function CatalogueAlbum({ id }: { id: string }) {
  const { data, error } = useLoaded<CatalogAlbumDetail>(`/api/discover/albums/${encodeURIComponent(id)}`, "Couldn't load this album.");
  if (!data) {
    return (
      <Unlit>
        <BackHeader title="Album" />
        {error ? <p className="problem" role="alert">{error}</p> : <Loading />}
      </Unlit>
    );
  }
  return <CatalogueAlbumPage album={data.album} tracks={data.tracks} />;
}

function CatalogueAlbumPage({ album, tracks }: { album: CatalogAlbum; tracks: CatalogAlbumDetail["tracks"] }) {
  const { nav, owned, personal } = useShared();
  const mine = ownedAlbum(owned, album);
  const isWished = personal.wishlist?.some((wish) => wish.id === album.id) ?? false;
  const lit: Album = { ...album, artUrls: [album.artUrl], tracks: [], download: null, needsLookup: false, edited: false };
  return (
    <Tinted album={lit}>
      <BackHeader title={album.title} />
      <div className="hero">
        <Cover album={lit} />
        <h1>{album.title}</h1>
        {album.artistId ? (
          <button type="button" className="hero-artist" onClick={() => nav.go({ page: "catalogue-artist", id: album.artistId! })}>
            {album.artist}
          </button>
        ) : (
          <p className="hero-artist">{album.artist}</p>
        )}
        <p className="hero-detail">{[album.type, album.year, count(tracks.length, "song")].filter(Boolean).join(", ")}</p>
      </div>
      <div className="play-bar">
        {mine ? (
          <button type="button" className="capsule" onClick={() => nav.go({ page: "album", id: mine.id })}>
            <CheckIcon />
            Open in your library
          </button>
        ) : (
          <button
            type="button"
            className={isWished ? "capsule quiet" : "capsule"}
            disabled={!personal.wishlist}
            onClick={() => {
              tap();
              void personal.toggleWish(album);
            }}
          >
            {isWished ? <WishFullIcon /> : <WishIcon />}
            {isWished ? "On your wishlist" : "Add to wishlist"}
          </button>
        )}
      </div>
      <ol className="songs numbered">
        {tracks.map((track) => (
          <li key={track.id} className="song still">
            <span className="song-number">{track.number}</span>
            <span className="song-text">
              <strong>{track.title}</strong>
            </span>
            <span className="song-time">{track.durationMs ? formatTime(track.durationMs / 1000) : ""}</span>
          </li>
        ))}
      </ol>
    </Tinted>
  );
}

/** Music that plays from the site it's on. It can be kept in the library. */
export function FreeAlbum({ site, id }: { site: FreeSite; id: string }) {
  const { albums, library, nav, player, say } = useShared();
  const path = `/api/free/${site}/${encodeURIComponent(id)}`;
  const { data: album, error } = useLoaded<Album>(path, "Couldn't load this recording.");
  const [adding, setAdding] = useState(false);
  if (!album) {
    return (
      <Unlit>
        <BackHeader title={SITE_NAMES[site]} />
        {error ? <p className="problem" role="alert">{error}</p> : <Loading />}
      </Unlit>
    );
  }
  const songs = songsOf(album);
  const source = `free/${site}/${id}`;
  const isMine = albums.some((other) => other.id === album.id);

  async function add() {
    setAdding(true);
    try {
      await request(path, "PUT");
      await library.reload(false);
      say("Added to your library.");
    } catch (cause) {
      say(messageFrom(cause, "Couldn't add that."));
    }
    setAdding(false);
  }

  return (
    <Tinted album={album}>
      <BackHeader title={album.title} />
      <div className="hero">
        <Cover album={album} />
        <h1>{album.title}</h1>
        <p className="hero-artist">{album.artist ?? "Unknown artist"}</p>
        <p className="hero-detail">{[album.year, songCount(album), SITE_NAMES[site]].filter(Boolean).join(", ")}</p>
      </div>
      <PlayBar songs={songs} source={source} />
      <div className="play-bar second">
        {isMine ? (
          <button type="button" className="plain" onClick={() => nav.go({ page: "album", id: album.id })}>
            <CheckIcon />
            Open in your library
          </button>
        ) : (
          <button type="button" className="plain" disabled={adding} onClick={() => void add()}>
            <PlusIcon />
            {adding ? "Adding…" : "Add to library"}
          </button>
        )}
        {album.free && (
          <button type="button" className="plain" onClick={() => void native.open({ url: album.free!.page })}>
            <ExternalIcon />
            See it on {SITE_NAMES[site]}
          </button>
        )}
      </div>
      <ol className="songs numbered">
        {songs.map((song, index) => (
          <li key={song.track.id}>
            <SongRow song={song} number={song.track.number ?? index + 1} onPlay={() => player.play(songs, song, source)} />
          </li>
        ))}
      </ol>
    </Tinted>
  );
}
