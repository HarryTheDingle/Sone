import { useMemo } from "react";
import type { Album } from "../shared/types";
import { HeartFullIcon, HeartIcon, PlayIcon } from "./icons";
import type { SongsById } from "./Playlists";
import { Sleeve } from "./Sleeve";
import { formatTime } from "./useChapters";
import { useShared } from "./usePersonal";
import type { Player } from "./usePlayer";
import { albumLink, playlistLink } from "./useRoute";

interface Props {
  albums: Album[];
  songs: SongsById;
  player: Player;
}

export function HomePage({ albums, songs, player }: Props) {
  const { personal } = useShared();
  const favourites = personal.favourites ?? [];
  const playlists = personal.playlists ?? [];
  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (h < 12) return "Good morning";
    if (h < 18) return "Good afternoon";
    return "Good evening";
  }, []);

  const musicAlbums = useMemo(() => albums.filter((a) => a.kind !== "audiobook"), [albums]);
  const audiobooks = useMemo(() => albums.filter((a) => a.kind === "audiobook"), [albums]);

  const continueBooks = useMemo(() => {
    return audiobooks
      .map((book) => ({ book, progress: personal.getBookProgress(book.id) }))
      .filter((item): item is { book: Album; progress: NonNullable<ReturnType<typeof personal.getBookProgress>> } =>
        Boolean(item.progress && item.progress.time > 0),
      )
      .sort((a, b) => b.progress.updatedAt - a.progress.updatedAt)
      .slice(0, 6);
  }, [audiobooks, personal]);

  const featured = musicAlbums[0] ?? null;
  const quickAlbums = musicAlbums.slice(0, Math.max(0, 6 - Math.min(2, playlists.length) - 1));

  // Pick up to 5 quick-play music tracks: favourited tracks first, then tracks from music albums.
  const topTracks = useMemo(() => {
    const list: Array<{ album: Album; track: Album["tracks"][number] }> = [];
    const seen = new Set<string>();
    for (const id of favourites) {
      const song = songs.get(id);
      if (song && song.track.playable && song.album.kind !== "audiobook" && !seen.has(id)) {
        seen.add(id);
        list.push(song);
        if (list.length >= 5) return list;
      }
    }
    for (const album of musicAlbums) {
      const first = album.tracks.find((t) => t.playable);
      if (first && !seen.has(first.id)) {
        seen.add(first.id);
        list.push({ album, track: first });
        if (list.length >= 5) return list;
      }
    }
    return list;
  }, [musicAlbums, favourites, songs]);

  function playAlbum(album: Album, event: React.MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    const queue = album.tracks.map((track) => ({ album, track }));
    const first = queue.find((s) => s.track.playable);
    if (first) player.play(queue, first, albumLink(album.id));
  }

  function resumeBook(book: Album, event: React.MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    const queue = book.tracks.map((track) => ({ album: book, track }));
    const progress = personal.getBookProgress(book.id);
    const resumeSong =
      (progress && queue.find((s) => s.track.id === progress.trackId)) ?? queue.find((s) => s.track.playable);
    if (resumeSong) {
      player.play(queue, resumeSong, albumLink(book.id), progress?.trackId === resumeSong.track.id ? progress.time : 0);
    }
  }

  return (
    <div className="home">
      <h1 className="home-greeting">{greeting}</h1>

      <section className="quick-grid" aria-label="Quick access">
        <a className="quick-card" href="#favourites">
          <span className="quick-tile liked-tile" aria-hidden="true">
            <HeartFullIcon />
          </span>
          <strong>Liked Songs</strong>
        </a>
        {playlists.slice(0, 2).map((pl) => (
          <a key={pl.id} className="quick-card" href={playlistLink(pl.id)}>
            <span className="quick-tile pl-tile" aria-hidden="true">
              {pl.name.slice(0, 1).toUpperCase()}
            </span>
            <strong>{pl.name}</strong>
          </a>
        ))}
        {quickAlbums.map((album) => (
          <a key={album.id} className="quick-card" href={albumLink(album.id)}>
            <Sleeve album={album} />
            <strong>{album.title}</strong>
            <button
              type="button"
              className="fab-play"
              aria-label={`Play ${album.title}`}
              onClick={(e) => playAlbum(album, e)}
            >
              <PlayIcon />
            </button>
          </a>
        ))}
      </section>

      {albums.length === 0 ? (
        <div className="notice home-empty">
          <h2>Your library is empty</h2>
          <p>
            Use the search bar above to find music and audiobooks, check what’s cached on TorBox, or stream &amp; save
            songs from Easynews.
          </p>
          <div className="album-actions">
            <a className="primary" href="#discover">Explore Discover</a>
          </div>
        </div>
      ) : (
        <>
          {continueBooks.length > 0 && (
            <section className="home-section">
              <div className="section-head">
                <h2>Continue Listening · Audiobooks</h2>
                <a href="#audiobooks" className="see-all">All audiobooks</a>
              </div>
              <ul className="continue-grid">
                {continueBooks.map(({ book, progress }) => {
                  const trackIdx = book.tracks.findIndex((t) => t.id === progress.trackId);
                  const partLabel =
                    book.tracks.length > 1 && trackIdx >= 0
                      ? `Part ${trackIdx + 1}/${book.tracks.length} · ${formatTime(progress.time)}`
                      : formatTime(progress.time);
                  const pct =
                    progress.duration > 0 ? Math.min(100, Math.round((progress.time / progress.duration) * 100)) : 0;
                  return (
                    <li key={book.id} className="continue-card">
                      <a href={albumLink(book.id)} className="continue-link">
                        <Sleeve album={book} />
                        <div className="continue-info">
                          <strong>{book.title}</strong>
                          <span>{book.artist ?? "Audiobook"}</span>
                          <span className="continue-pos">{partLabel}</span>
                          {pct > 0 && (
                            <div className="progress-track" aria-hidden="true">
                              <div className="progress-fill" style={{ width: `${pct}%` }} />
                            </div>
                          )}
                        </div>
                      </a>
                      <button
                        type="button"
                        className="primary continue-resume"
                        onClick={(e) => resumeBook(book, e)}
                        aria-label={`Resume ${book.title}`}
                      >
                        <PlayIcon />
                        <span>Resume</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {(featured || topTracks.length > 0) && (
            <section className="home-split">
              {featured && (
                <div className="home-featured">
                  <div className="section-head">
                    <h2>Selected Album</h2>
                  </div>
                  <a className="featured-card" href={albumLink(featured.id)}>
                    <div className="featured-art">
                      <Sleeve album={featured} />
                      <button
                        type="button"
                        className="fab-play fab-lg"
                        aria-label={`Play ${featured.title}`}
                        onClick={(e) => playAlbum(featured, e)}
                      >
                        <PlayIcon />
                      </button>
                    </div>
                    <div className="featured-meta">
                      <span className="eyebrow">{featured.artist ?? "Album"}</span>
                      <h3>{featured.title}</h3>
                      <p>
                        {featured.tracks.length} {featured.tracks.length === 1 ? "song" : "songs"}
                        {featured.year ? ` · ${featured.year}` : ""}
                      </p>
                    </div>
                  </a>
                </div>
              )}

              {topTracks.length > 0 && (
                <div className="home-tracks">
                  <div className="section-head">
                    <h2>Quick Picks</h2>
                    <a href="#favourites" className="see-all">Liked Songs</a>
                  </div>
                  <ul className="compact-tracks">
                    {topTracks.map((song) => {
                      const liked = favourites.includes(song.track.id);
                      const active = player.track?.id === song.track.id;
                      return (
                        <li key={song.track.id} className="compact-track">
                          <button
                            type="button"
                            className="compact-track-btn"
                            aria-current={active || undefined}
                            onClick={() => player.play(topTracks, song, "#")}
                          >
                            <Sleeve album={song.album} />
                            <span className="compact-track-text">
                              <strong>{song.track.title}</strong>
                              <span>{song.album.artist ?? song.album.title}</span>
                            </span>
                          </button>
                          <button
                            type="button"
                            className="icon-sm favourite"
                            aria-pressed={liked}
                            aria-label={liked ? "Remove from Liked Songs" : "Save to Liked Songs"}
                            onClick={() => personal.toggleFavourite(song)}
                          >
                            {liked ? <HeartFullIcon /> : <HeartIcon />}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </section>
          )}

          {musicAlbums.length > 0 && (
            <section className="home-section">
              <div className="section-head">
                <h2>Your Music</h2>
                <a href="#albums" className="see-all">Show all</a>
              </div>
              <ul className="shelf">
                {musicAlbums.slice(0, 12).map((album) => (
                  <li key={album.id} className="card">
                    <a href={albumLink(album.id)} aria-current={player.album?.id === album.id || undefined}>
                      <div className="card-art">
                        <Sleeve album={album} />
                        <button
                          type="button"
                          className="fab-play"
                          aria-label={`Play ${album.title}`}
                          onClick={(e) => playAlbum(album, e)}
                        >
                          <PlayIcon />
                        </button>
                      </div>
                      <strong>{album.title}</strong>
                      <span>{album.artist ?? "Unknown artist"}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {audiobooks.length > 0 && (
            <section className="home-section">
              <div className="section-head">
                <h2>Your Audiobooks</h2>
                <a href="#audiobooks" className="see-all">Show all</a>
              </div>
              <ul className="shelf">
                {audiobooks.slice(0, 8).map((book) => {
                  const prog = personal.getBookProgress(book.id);
                  return (
                    <li key={book.id} className="card">
                      <a href={albumLink(book.id)} aria-current={player.album?.id === book.id || undefined}>
                        <div className="card-art">
                          <Sleeve album={book} />
                          {prog && prog.time > 0 && (
                            <span className="card-badge">{formatTime(prog.time)}</span>
                          )}
                          <button
                            type="button"
                            className="fab-play"
                            aria-label={`Resume ${book.title}`}
                            onClick={(e) => resumeBook(book, e)}
                          >
                            <PlayIcon />
                          </button>
                        </div>
                        <strong>{book.title}</strong>
                        <span>{book.artist ?? "Audiobook"}</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
