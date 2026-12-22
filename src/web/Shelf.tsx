import type { Album } from "../shared/types";
import { PlayIcon } from "./icons";
import { search } from "./search";
import { Sleeve } from "./Sleeve";
import { SongList } from "./Songs";
import type { Player } from "./usePlayer";
import { albumLink, artistLink, searchLink } from "./useRoute";

export function AlbumGrid({
  albums,
  playingId,
  player,
}: {
  albums: Album[];
  playingId?: string;
  player?: Player;
}) {
  function playAlbum(album: Album, event: React.MouseEvent) {
    if (!player) return;
    event.preventDefault();
    event.stopPropagation();
    const queue = album.tracks.map((track) => ({ album, track }));
    const first = queue.find((s) => s.track.playable);
    if (first) player.play(queue, first, albumLink(album.id));
  }

  return (
    <ul className="shelf">
      {albums.map((album) => (
        <li key={album.id} className="card">
          <a href={albumLink(album.id)} aria-current={playingId === album.id || undefined}>
            <div className="card-art">
              <Sleeve album={album} />
              {player && (
                <button
                  type="button"
                  className="fab-play"
                  aria-label={`Play ${album.title}`}
                  onClick={(e) => playAlbum(album, e)}
                >
                  <PlayIcon />
                </button>
              )}
            </div>
            <strong>{album.title}</strong>
            <span>{album.artist ?? "Unknown artist"}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

const TABS = [
  { page: "albums", href: "#albums", label: "Albums" },
  { page: "artists", href: "#artists", label: "Artists" },
  { page: "playlists", href: "#playlists", label: "Playlists" },
  { page: "stats", href: "#stats", label: "Stats" },
] as const;

export function LibraryTabs({ page }: { page: (typeof TABS)[number]["page"] }) {
  return (
    <nav className="tabs" aria-label="Library">
      {TABS.map((tab) => (
        <a key={tab.page} href={tab.href} aria-current={page === tab.page ? "page" : undefined}>
          {tab.label}
        </a>
      ))}
    </nav>
  );
}

export function ArtistList({ artists, albums }: { artists: string[]; albums: Album[] }) {
  return (
    <ul className="artists">
      {artists.map((artist) => {
        const count = albums.filter((album) => album.artist === artist).length;
        return (
          <li key={artist}>
            <a href={artistLink(artist)}>
              <strong>{artist}</strong>
              <span>{count === 1 ? "1 album" : `${count} albums`}</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

export function ArtistPage({ name, albums, playingId }: { name: string; albums: Album[]; playingId?: string }) {
  const theirs = albums.filter((album) => album.artist === name);
  return (
    <>
      <a className="back" href="#artists">Artists</a>
      <h1>{name}</h1>
      {theirs.length > 0 ? (
        <AlbumGrid albums={theirs} playingId={playingId} />
      ) : (
        <p className="notice">There are no albums by this artist now. The name may have been corrected.</p>
      )}
    </>
  );
}

export function SearchPage({ query, albums, player }: { query: string; albums: Album[]; player: Player }) {
  const found = search(albums, query);
  const nothing = !found.artists.length && !found.albums.length && !found.songs.length;
  return (
    <div className="results">
      <div className="section-head">
        <h1>{nothing ? `Nothing in your library matches “${query}”` : `Results for “${query}”`}</h1>
        <a className="secondary" href="#discover">Search Discover instead</a>
      </div>
      {nothing && (
        <p className="notice">
          Library search checks saved music. Use <a className="sp-link" href="#discover">Discover</a> to find and add new albums or songs.
        </p>
      )}
      {found.artists.length > 0 && (
        <section>
          <h2>Artists</h2>
          <ArtistList artists={found.artists} albums={albums} />
        </section>
      )}
      {found.albums.length > 0 && (
        <section>
          <h2>Albums</h2>
          <AlbumGrid albums={found.albums} playingId={player.album?.id} player={player} />
        </section>
      )}
      {found.songs.length > 0 && (
        <section>
          <h2>Songs</h2>
          <SongList songs={found.songs} source={searchLink(query)} player={player} />
        </section>
      )}
    </div>
  );
}
