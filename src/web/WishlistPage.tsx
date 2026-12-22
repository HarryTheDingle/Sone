import type { Album, CatalogAlbum } from "../shared/types";
import { ownedAlbum, type OwnedAlbums } from "./DiscoverPage";
import { PlayAlbumButton } from "./FreePage";
import { HeartFullIcon, HeartIcon } from "./icons";
import { NotLoaded } from "./Playlists";
import { Sleeve } from "./Sleeve";
import { useShared } from "./usePersonal";
import type { Player } from "./usePlayer";
import { albumLink, discoverArtistLink } from "./useRoute";

export function WishButton({ album }: { album: CatalogAlbum }) {
  const { personal } = useShared();
  const wished = personal.wishlist?.some((wish) => wish.id === album.id) ?? false;
  return (
    <button
      className="icon card-action favourite"
      aria-pressed={wished}
      aria-label={`Wishlist ${album.title}`}
      disabled={!personal.wishlist}
      onClick={() => personal.toggleWish(album)}
    >
      {wished ? <HeartFullIcon /> : <HeartIcon />}
    </button>
  );
}

export function WishlistPage({ owned, player }: { owned: OwnedAlbums; player: Player }) {
  const { personal } = useShared();
  if (!personal.wishlist) return <NotLoaded />;
  return (
    <div className="discover">
      <a className="back" href="#discover">Discover</a>
      <h1>Wishlist</h1>
      {personal.wishlist.length === 0 && (
        <p className="notice">Tap the heart on an album in Discover to keep it here. It shows when the album is in your library.</p>
      )}
      <ul className="shelf">
        {personal.wishlist.map((album) => (
          <Wish key={album.id} album={album} existing={ownedAlbum(owned, album)} player={player} />
        ))}
      </ul>
    </div>
  );
}

function Wish({ album, existing, player }: { album: CatalogAlbum; existing: Album | undefined; player: Player }) {
  const { personal } = useShared();
  const href = existing ? albumLink(existing.id) : album.artistId ? discoverArtistLink(album.artistId) : undefined;
  return (
    <li className="discover-card">
      <a href={href}>
        <Sleeve album={{ ...album, artUrls: [album.artUrl] }} />
        <strong>{album.title}</strong>
        <span>{[album.artist, album.year].filter(Boolean).join(", ")}</span>
        {existing && <span className="badge badge-owned">In library</span>}
      </a>
      {existing ? <PlayAlbumButton album={existing} player={player} /> : null}
      <button className="text" onClick={() => personal.toggleWish(album)}>Remove</button>
    </li>
  );
}
