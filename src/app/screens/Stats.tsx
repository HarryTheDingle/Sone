import { useEffect, useState } from "react";
import type { Stats } from "../../shared/personal";
import { listeningTime, rank } from "../../web/stats";
import { messageFrom, request } from "../../web/useLibrary";
import { useShared } from "../context";
import { AlbumTile, SongRow } from "../songs";
import { BackHeader, count, Empty, Loading, Section, Segments } from "../ui";

const PERIODS = [
  { value: "30", label: "Last 30 days" },
  { value: "0", label: "All time" },
] as const;

const plays = (n: number) => count(n, "play");

export function StatsScreen() {
  const { nav, player, songs } = useShared();
  const [days, setDays] = useState<"30" | "0">("30");
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    setError(null);
    request<Stats>(`/api/me/stats?days=${days}`).then(
      (loaded) => !stale && setStats(loaded),
      (cause) => !stale && setError(messageFrom(cause, "Couldn't load your listening.")),
    );
    return () => {
      stale = true;
    };
  }, [days]);

  const top = stats && rank(stats, songs);
  const most = top?.artists[0]?.plays ?? 1;
  const topSongs = top?.songs.slice(0, 20).map(({ item }) => item) ?? [];

  return (
    <div className="page" data-scroll>
      <BackHeader title="Your listening" big />
      <Segments label="Period" options={PERIODS} value={days} onChange={setDays} />
      {error && <p className="problem" role="alert">{error}</p>}
      {!stats && !error && <Loading />}
      {stats?.plays === 0 && (
        <Empty title="Nothing to show yet">
          <p>A song counts once you've heard 30 seconds of it.</p>
        </Empty>
      )}
      {stats && stats.plays > 0 && top && (
        <>
          <p className="total">
            <strong>{listeningTime(stats.seconds)}</strong>
            <span>over {plays(stats.plays)}</span>
          </p>
          {top.artists.length > 0 && (
            <Section title="Artists">
              <ol className="ranks">
                {top.artists.slice(0, 5).map(({ item: artist, plays: n }) => (
                  <li key={artist}>
                    <button type="button" onClick={() => nav.go({ page: "artist", name: artist })}>
                      <span className="rank-bar" style={{ width: `${(n / most) * 100}%` }} />
                      <strong>{artist}</strong>
                      <span>{plays(n)}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </Section>
          )}
          {top.albums.length > 0 && (
            <Section title="Albums">
              <ul className="grid">
                {top.albums.slice(0, 6).map(({ item: album, plays: n }) => (
                  <li key={album.id}>
                    <AlbumTile album={album} detail={plays(n)} />
                  </li>
                ))}
              </ul>
            </Section>
          )}
          <Section title="Songs">
            <ul className="songs">
              {top.songs.slice(0, 20).map(({ item: song, plays: n }) => (
                <li key={song.track.id}>
                  <SongRow song={song} detail={[song.album.artist, plays(n)].filter(Boolean).join(", ")} onPlay={() => player.play(topSongs, song, "stats")} />
                </li>
              ))}
            </ul>
          </Section>
        </>
      )}
    </div>
  );
}
