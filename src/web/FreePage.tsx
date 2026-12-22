import { useEffect, useState, type FormEvent } from "react";
import type { Album, FreeSearchResult, FreeSite } from "../shared/types";
import { PlayIcon } from "./icons";
import { Sleeve } from "./Sleeve";
import { PlayButtons } from "./Songs";
import { messageFrom, request } from "./useLibrary";
import type { Player } from "./usePlayer";
import { albumLink, freeAlbumLink, freeSearchLink } from "./useRoute";

export const SITE_NAMES: Record<FreeSite, string> = { archive: "Internet Archive", jamendo: "Jamendo" };

/** Loads something for as long as the component shows it. */
function useLoaded<T>(url: string | null, problem: string) {
  const [state, setState] = useState<{ url: string; data?: T; error?: string } | null>(null);
  useEffect(() => {
    if (!url) return;
    let stale = false;
    request<T>(url).then(
      (data) => !stale && setState({ url, data }),
      (cause) => !stale && setState({ url, error: messageFrom(cause, problem) }),
    );
    return () => {
      stale = true;
    };
  }, [url, problem]);
  const current = state?.url === url ? state : null;
  return { data: current?.data, error: current?.error, loading: url !== null && !current };
}

export function FreePage({ query, albums }: { query: string; albums: Album[] }) {
  const { data, error, loading } = useLoaded<FreeSearchResult>(
    query ? `/api/free?q=${encodeURIComponent(query)}` : null,
    "Couldn't search for free music.",
  );
  const owned = new Set(albums.map((album) => album.id));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("query")).trim();
    if (value) location.hash = freeSearchLink(value);
  }

  return (
    <div className="discover">
      <a className="back" href="#discover">Discover</a>
      <h1>Free music</h1>
      <form className="discover-form" onSubmit={submit}>
        <input
          key={query}
          type="search"
          name="query"
          defaultValue={query}
          placeholder="Artist, venue or city"
          aria-label="Search free music"
          required
        />
        <button className="primary">Search</button>
      </form>
      {!query && (
        <p className="notice">
          Find live shows on the Internet Archive and albums on Jamendo, from artists who let anyone listen. Play them here
          or add them to your library.
        </p>
      )}
      {loading && <p className="notice">Searching…</p>}
      {error && <p className="notice" role="alert">{error}</p>}
      {data && (
        <>
          <SiteProblems sites={data.sites} />
          {data.albums.length === 0 && data.sites.archive === "ok" && (
            <p className="notice">Nothing matches “{query}”. Try just the artist's name.</p>
          )}
          <ul className="shelf">
            {data.albums.map((album) => (
              <li key={`${album.site}-${album.id}`}>
                <a href={freeAlbumLink(album.site, album.id)}>
                  <Sleeve album={{ ...album, artUrls: album.artUrl ? [album.artUrl] : [] }} />
                  <strong>{album.title}</strong>
                  <span>{[album.artist, album.detail ?? album.year].filter(Boolean).join(", ")}</span>
                  {owned.has(`${album.site}-${album.id}`) && <span className="badge badge-owned">In library</span>}
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function SiteProblems({ sites }: { sites: FreeSearchResult["sites"] }) {
  const failed = (["archive", "jamendo"] as const).filter((site) => sites[site] === "error");
  return (
    <p className="discover-meta">
      {failed.map((site) => `${SITE_NAMES[site]} isn't responding. `)}
      {sites.jamendo === "unconfigured" && "Jamendo isn't set up yet, so these are from the Internet Archive."}
    </p>
  );
}

interface FreeAlbumProps {
  site: FreeSite;
  id: string;
  albums: Album[];
  player: Player;
  say(message: string): void;
  onChanged(): Promise<void>;
}

/** Lets someone listen before adding an album to the library. */
export function FreeAlbumPage({ site, id, albums, player, say, onChanged }: FreeAlbumProps) {
  const url = `/api/free/${site}/${encodeURIComponent(id)}`;
  const { data: album, error, loading } = useLoaded<Album>(url, "Couldn't load this recording.");
  const [adding, setAdding] = useState(false);
  if (loading) return <p className="notice">Loading…</p>;
  if (!album) return <p className="notice" role="alert">{error}</p>;

  const songs = album.tracks.map((track) => ({ album, track }));
  const source = freeAlbumLink(site, id);
  const inLibrary = albums.some((other) => other.id === album.id);

  async function add() {
    setAdding(true);
    try {
      await request(url, "PUT");
      await onChanged();
      say("Added to the library.");
    } catch (cause) {
      say(messageFrom(cause, "Couldn't add that."));
    }
    setAdding(false);
  }

  return (
    <article className="album">
      <div className="album-side">
        <a className="back" href="#free">Free music</a>
        <Sleeve album={album} />
      </div>
      <div className="album-main">
        <h1>{album.title}</h1>
        <p className="album-artist">{album.artist ?? "Unknown artist"}</p>
        <div className="album-actions">
          <PlayButtons songs={songs} source={source} label="Play" player={player} />
          {inLibrary ? (
            <a className="secondary" href={albumLink(album.id)}>Open in your library</a>
          ) : (
            <button className="secondary" disabled={adding} onClick={add}>{adding ? "Adding…" : "Add to library"}</button>
          )}
          <SiteLink album={album} />
        </div>
        <ol className="tracks">
          {songs.map((song) => (
            <li key={song.track.id}>
              <button
                className="track"
                aria-current={player.track?.id === song.track.id || undefined}
                onClick={() => player.play(songs, song, source)}
              >
                <span className="track-number">{song.track.number ?? ""}</span>
                <span>{song.track.title}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </article>
  );
}

export function SiteLink({ album }: { album: Album }) {
  if (!album.free) return null;
  return (
    <a className="text" href={album.free.page} target="_blank" rel="noreferrer">
      See it on {SITE_NAMES[album.free.site]}
    </a>
  );
}

/** Plays an album in the library from the start. */
export function PlayAlbumButton({ album, player }: { album: Album; player: Player }) {
  const songs = album.tracks.map((track) => ({ album, track }));
  const first = songs.find((song) => song.track.playable);
  if (!first) return null;
  return (
    <button
      className="icon play card-action"
      aria-label={`Play ${album.title}`}
      onClick={() => player.play(songs, first, albumLink(album.id))}
    >
      <PlayIcon />
    </button>
  );
}
