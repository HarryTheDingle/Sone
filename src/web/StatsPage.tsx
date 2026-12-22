import { useEffect, useState } from "react";
import type { Stats } from "../shared/personal";
import { SongList } from "./Songs";
import { listeningTime, rank } from "./stats";
import type { SongsById } from "./Playlists";
import { messageFrom, request } from "./useLibrary";
import type { Player } from "./usePlayer";
import { albumLink, artistLink } from "./useRoute";
import { Sleeve } from "./Sleeve";

const plays = (n: number) => (n === 1 ? "1 play" : `${n.toLocaleString("en-GB")} plays`);

export function StatsPage({ songs, player }: { songs: SongsById; player: Player }) {
  const [days, setDays] = useState<30 | 0>(30);
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    setError(null);
    request<Stats>(`/api/me/stats?days=${days}`).then(
      (loaded) => !stale && setStats(loaded),
      (cause) => !stale && setError(messageFrom(cause, "Couldn't load your stats.")),
    );
    return () => {
      stale = true;
    };
  }, [days]);

  if (error) return <p className="notice" role="alert">{error}</p>;
  if (!stats) return <p className="notice">Loading…</p>;
  const top = rank(stats, songs);

  return (
    <div className="results stats">
      <div className="album-actions" role="group" aria-label="Period">
        <button className="secondary" aria-pressed={days === 30} onClick={() => setDays(30)}>Last 30 days</button>
        <button className="secondary" aria-pressed={days === 0} onClick={() => setDays(0)}>All time</button>
      </div>
      {stats.plays === 0 ? (
        <p className="notice">Nothing to show yet. A song counts once you've heard 30 seconds of it.</p>
      ) : (
        <p className="stats-total">
          You've listened for {listeningTime(stats.seconds)}, over {plays(stats.plays)}.
        </p>
      )}
      {top.artists.length > 0 && (
        <section>
          <h2>Artists</h2>
          <ol className="artists">
            {top.artists.slice(0, 5).map(({ item: artist, plays: n }) => (
              <li key={artist}>
                <a href={artistLink(artist)}>
                  <strong>{artist}</strong>
                  <span>{plays(n)}</span>
                </a>
              </li>
            ))}
          </ol>
        </section>
      )}
      {top.albums.length > 0 && (
        <section>
          <h2>Albums</h2>
          <ol className="shelf">
            {top.albums.slice(0, 6).map(({ item: album, plays: n }) => (
              <li key={album.id} className="card">
                <a href={albumLink(album.id)}>
                  <Sleeve album={album} />
                  <strong>{album.title}</strong>
                  <span>{plays(n)}</span>
                </a>
              </li>
            ))}
          </ol>
        </section>
      )}
      {top.songs.length > 0 && (
        <section>
          <h2>Songs</h2>
          <SongList songs={top.songs.slice(0, 20).map(({ item }) => item)} source="#stats" player={player} />
        </section>
      )}
    </div>
  );
}
