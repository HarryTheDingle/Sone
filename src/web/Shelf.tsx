import type { Album } from "../shared/types";
import { search } from "./search";
import { Sleeve } from "./Sleeve";
import type { Player } from "./usePlayer";
import { albumLink, artistLink } from "./useRoute";

export function AlbumGrid({ albums, playingId }: { albums: Album[]; playingId?: string }) {
  return (
    <ul className="shelf">
      {albums.map((album) => (
        <li key={album.id}>
          <a href={albumLink(album.id)} aria-current={playingId === album.id || undefined}>
            <Sleeve album={album} />
            <strong>{album.title}</strong>
            <span>{album.artist ?? "Unknown artist"}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export function LibraryTabs({ page }: { page: "albums" | "artists" }) {
  return (
    <nav className="tabs" aria-label="Library">
      <a href="#" aria-current={page === "albums" ? "page" : undefined}>Albums</a>
      <a href="#artists" aria-current={page === "artists" ? "page" : undefined}>Artists</a>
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
      <h1>{nothing ? `Nothing matches “${query}”` : `Results for “${query}”`}</h1>
      {nothing && <p className="notice">Search looks at the artists, albums and songs you've saved.</p>}
      {found.artists.length > 0 && (
        <section>
          <h2>Artists</h2>
          <ArtistList artists={found.artists} albums={albums} />
        </section>
      )}
      {found.albums.length > 0 && (
        <section>
          <h2>Albums</h2>
          <AlbumGrid albums={found.albums} playingId={player.album?.id} />
        </section>
      )}
      {found.songs.length > 0 && (
        <section>
          <h2>Songs</h2>
          <ul>
            {found.songs.map(({ album, track }) => (
              <li key={track.id}>
                <button
                  className="song"
                  disabled={!track.playable}
                  aria-current={player.track?.id === track.id || undefined}
                  onClick={() => player.play(album, track)}
                >
                  <Sleeve album={album} />
                  <span>
                    <strong>{track.title}</strong>
                    <span>{[album.artist, album.title].filter(Boolean).join(", ")}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
