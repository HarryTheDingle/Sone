import { useMemo, useState } from "react";
import type {
  AddDownloadResult,
  Album,
  CatalogAlbum,
  CatalogAlbumDetail,
  CatalogArtistDetail,
  CatalogBook,
  CatalogTrack,
  EasynewsRelease,
  FreeSite,
  ReleaseSearchResult,
  TorrentRelease,
} from "../../shared/types";
import { SITE_NAMES } from "../../shared/sites";
import { ownedAlbum } from "../../web/owned";
import { formatTime } from "../../web/useChapters";
import { messageFrom, request } from "../../web/useLibrary";
import { useLoaded } from "../../web/useLoaded";
import type { Song } from "../../web/useQueue";
import { useShared } from "../context";
import { BookIcon, CheckIcon, ExternalIcon, MoreIcon, PlayIcon, PlusIcon, WishFullIcon, WishIcon } from "../icons";
import { SongSheet } from "../menus";
import { native } from "../native";
import { PlayBar, songCount, SongRow, songsOf } from "../songs";
import { BackHeader, Cover, count, Loading, Round, Row, Section, tap } from "../ui";
import { Tinted, Unlit } from "./AlbumScreen";
import { CatalogueGrid } from "./Search";

const QUALITY_RANK: Record<string, number> = {
  FLAC: 100,
  ALAC: 95,
  WAV: 90,
  OPUS: 75,
  M4A: 70,
  AAC: 70,
  OGG: 65,
  MP3: 60,
};

function rankTorrent(t: TorrentRelease): number {
  const fmt = QUALITY_RANK[(t.format ?? "").toUpperCase()] ?? 30;
  return (t.cached ? 1_000_000 : 0) + fmt * 1000 + Math.min(t.seeders, 999);
}

function rankEasynews(e: EasynewsRelease): number {
  return (QUALITY_RANK[e.format.toUpperCase()] ?? 30) * 1000 + Math.min(e.sizeBytes / 1_000_000, 999);
}

function trackTokens(title: string): string[] {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function matchEasynews(title: string, list: EasynewsRelease[]): EasynewsRelease | null {
  const tokens = trackTokens(title);
  if (tokens.length === 0) return null;
  const matches = list.filter((e) => {
    const hay = `${e.title} ${e.filename}`.toLowerCase();
    return tokens.every((t) => hay.includes(t));
  });
  return matches.sort((a, b) => rankEasynews(b) - rankEasynews(a))[0] ?? null;
}

function matchLibrarySong(title: string, album: Album | undefined): Song | null {
  if (!album) return null;
  const tokens = trackTokens(title);
  if (tokens.length === 0) return null;
  const found = album.tracks.find((t) => t.playable && tokens.every((tok) => t.title.toLowerCase().includes(tok)));
  return found ? { album, track: found } : null;
}

function easynewsSong(en: EasynewsRelease, album: CatalogAlbum, title: string, url: string): Song {
  const track = {
    id: `easynews-${en.id}`,
    title,
    disc: 1,
    number: 1,
    format: en.format.toUpperCase(),
    playable: true,
    url,
  };
  return {
    album: {
      id: `easynews-${en.id}`,
      title: album.title,
      artist: album.artist,
      year: album.year,
      artUrls: album.artUrl ? [album.artUrl] : [],
      tracks: [track],
      download: null,
      needsLookup: false,
      edited: false,
    },
    track,
  };
}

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
  const { library, nav, owned, personal, player, say, showSheet } = useShared();
  const [addingAlbum, setAddingAlbum] = useState(false);
  const [albumAdded, setAlbumAdded] = useState(false);
  const [busyTrack, setBusyTrack] = useState<string | null>(null);

  const searchPath = useMemo(() => {
    const q = [album.artist === "Various Artists" ? null : album.artist, album.title].filter(Boolean).join(" ");
    if (!q) return null;
    const params = new URLSearchParams({ q });
    if (album.artist) params.set("artist", album.artist);
    if (album.title) params.set("album", album.title);
    return `/api/search?${params.toString()}`;
  }, [album.artist, album.title]);

  const { data: releases } = useLoaded<ReleaseSearchResult>(searchPath, "Couldn't check availability.");
  const bestTorrent = useMemo(
    () => (releases?.torrents.length ? [...releases.torrents].sort((a, b) => rankTorrent(b) - rankTorrent(a))[0] ?? null : null),
    [releases],
  );

  const mine = ownedAlbum(owned, album);
  const fullAlbum =
    mine && (!mine.id.startsWith("easynews-") || (tracks.length > 0 && mine.tracks.length >= tracks.length))
      ? mine
      : undefined;
  const isWished = personal.wishlist?.some((wish) => wish.id === album.id) ?? false;
  const lit: Album = { ...album, artUrls: [album.artUrl], tracks: [], download: null, needsLookup: false, edited: false };

  const matches = useMemo(() => {
    const map = new Map<string, { libSong: Song | null; easynews: EasynewsRelease | null }>();
    const en = releases?.easynews ?? [];
    for (const track of tracks) {
      map.set(track.id, {
        libSong: matchLibrarySong(track.title, mine),
        easynews: matchEasynews(track.title, en),
      });
    }
    return map;
  }, [tracks, mine, releases]);

  const streamableCount = useMemo(() => {
    let n = 0;
    for (const m of matches.values()) if (m.libSong || m.easynews) n += 1;
    return n;
  }, [matches]);

  async function addFullAlbum() {
    if (!bestTorrent?.magnet || addingAlbum || albumAdded) return;
    setAddingAlbum(true);
    try {
      const res = await request<AddDownloadResult>("/api/torbox/add", "POST", {
        type: "torrent",
        magnet: bestTorrent.magnet,
        name: bestTorrent.title,
      });
      setAlbumAdded(true);
      say(res.detail || "Added album to your library.");
      void library.reload(true);
    } catch (cause) {
      say(messageFrom(cause, "Couldn't add album to TorBox."));
    } finally {
      setAddingAlbum(false);
    }
  }

  async function resolveTrack(track: CatalogTrack, saveToLibrary: boolean): Promise<Song | null> {
    const matched = matches.get(track.id);
    if (matched?.libSong) return matched.libSong;

    let en = matched?.easynews ?? null;
    if (!en?.targetToken) {
      setBusyTrack(track.id);
      try {
        const q = [album.artist, track.title].filter(Boolean).join(" ");
        const res = await request<ReleaseSearchResult>(`/api/search?q=${encodeURIComponent(q)}`);
        en = [...res.easynews].sort((a, b) => rankEasynews(b) - rankEasynews(a))[0] ?? null;
      } catch (cause) {
        say(messageFrom(cause, "Couldn't look up that song."));
        return null;
      } finally {
        setBusyTrack(null);
      }
    }

    if (!en?.targetToken) {
      say(bestTorrent ? "Not on Easynews — add the full album via TorBox." : "No stream found on Easynews or TorBox.");
      return null;
    }

    if (saveToLibrary) {
      setBusyTrack(track.id);
      try {
        await request("/api/easynews/library", "POST", {
          id: en.id,
          title: track.title,
          artist: album.artist,
          album: album.title,
          year: album.year,
          artUrl: album.artUrl,
          filename: en.filename,
          format: en.format,
          sizeBytes: en.sizeBytes,
          duration: en.duration,
          targetToken: en.targetToken,
        });
        void library.reload(false);
        return easynewsSong(en, album, track.title, `/api/easynews/tracks/${encodeURIComponent(en.id)}`);
      } catch (cause) {
        say(messageFrom(cause, "Couldn't save that song."));
        return null;
      } finally {
        setBusyTrack(null);
      }
    }

    return easynewsSong(en, album, track.title, `/api/easynews/stream?target=${encodeURIComponent(en.targetToken)}`);
  }

  async function playPrimary() {
    if (fullAlbum) {
      const queue = songsOf(fullAlbum);
      const first = queue.find((s) => s.track.playable);
      if (first) player.play(queue, first, `album/${fullAlbum.id}`);
      return;
    }
    const queue: Song[] = [];
    for (const track of tracks) {
      const m = matches.get(track.id);
      if (m?.libSong) queue.push(m.libSong);
      else if (m?.easynews?.targetToken) {
        queue.push(easynewsSong(m.easynews, album, track.title, `/api/easynews/stream?target=${encodeURIComponent(m.easynews.targetToken)}`));
      }
    }
    if (queue.length > 0) {
      player.play(queue, queue[0]!, `catalogue-album/${album.id}`);
      return;
    }
    if (bestTorrent) await addFullAlbum();
  }

  const canPlay = Boolean(fullAlbum || streamableCount > 0 || bestTorrent);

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
        <button
          type="button"
          className="capsule"
          disabled={!canPlay || addingAlbum}
          onClick={() => {
            tap();
            void playPrimary();
          }}
        >
          <PlayIcon />
          {fullAlbum || streamableCount > 0
            ? "Play"
            : addingAlbum
              ? "Adding…"
              : bestTorrent
                ? bestTorrent.cached
                  ? "Add & Play"
                  : "Add via TorBox"
                : releases
                  ? "Unavailable"
                  : "Checking…"}
        </button>
        {fullAlbum ? (
          <button type="button" className="capsule quiet" onClick={() => nav.go({ page: "album", id: fullAlbum.id })}>
            <CheckIcon />
            In library
          </button>
        ) : bestTorrent ? (
          <button
            type="button"
            className="capsule quiet"
            disabled={addingAlbum || albumAdded}
            onClick={() => {
              tap();
              void addFullAlbum();
            }}
          >
            {albumAdded ? <CheckIcon /> : <PlusIcon />}
            {albumAdded ? "Added" : addingAlbum ? "Adding…" : bestTorrent.cached ? "Add (Instant)" : "Add album"}
          </button>
        ) : (
          <button
            type="button"
            className="capsule quiet"
            disabled={!personal.wishlist}
            onClick={() => {
              tap();
              void personal.toggleWish(album);
            }}
          >
            {isWished ? <WishFullIcon /> : <WishIcon />}
            {isWished ? "Wishlisted" : "Wishlist"}
          </button>
        )}
      </div>
      <ol className="songs numbered">
        {tracks.map((track) => {
          const isBusy = busyTrack === track.id;
          return (
            <li key={track.id} className="song">
              <button
                type="button"
                className="song-main"
                disabled={isBusy}
                onClick={async () => {
                  const song = await resolveTrack(track, false);
                  if (song) player.play([song], song, `catalogue-album/${album.id}`);
                }}
              >
                <span className="song-number">{track.number}</span>
                <span className="song-text">
                  <strong>{track.title}</strong>
                  {isBusy && <span>Finding stream…</span>}
                </span>
                <span className="song-time">{track.durationMs ? formatTime(track.durationMs / 1000) : ""}</span>
              </button>
              <Round
                label={`More for ${track.title}`}
                disabled={isBusy}
                onClick={async () => {
                  const song = await resolveTrack(track, true);
                  if (song) showSheet(<SongSheet song={song} />);
                }}
              >
                <MoreIcon />
              </Round>
            </li>
          );
        })}
      </ol>
    </Tinted>
  );
}

interface AudiobookSearchResponse {
  query: string;
  books: CatalogBook[];
  torrents: TorrentRelease[];
  easynews: EasynewsRelease[];
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

export function CatalogueBook({ book }: { book: CatalogBook }) {
  const { library, nav, owned, say } = useShared();
  const [adding, setAdding] = useState<Record<string, boolean>>({});
  const [added, setAdded] = useState<Record<string, boolean>>({});

  const query = [book.author, book.title].filter(Boolean).join(" ");
  const { data, error, loading } = useLoaded<AudiobookSearchResponse>(
    query ? `/api/audiobooks/search?q=${encodeURIComponent(query)}` : null,
    "Couldn't check audiobook releases.",
  );

  const torrents = useMemo(
    () => (data?.torrents ? [...data.torrents].sort((a, b) => rankTorrent(b) - rankTorrent(a)) : []),
    [data],
  );
  const best = torrents[0] ?? null;

  const mine = ownedAlbum(owned, { title: book.title, artist: book.author });
  const lit: Album = {
    id: `book-${book.id}`,
    title: book.title,
    artist: book.author,
    year: book.year,
    artUrls: book.artUrl ? [book.artUrl] : [],
    tracks: [],
    download: null,
    needsLookup: false,
    edited: false,
    kind: "audiobook",
  };

  async function addRelease(release: TorrentRelease) {
    if (!release.magnet || adding[release.id] || added[release.id]) return;
    setAdding((s) => ({ ...s, [release.id]: true }));
    try {
      const res = await request<AddDownloadResult>("/api/torbox/add", "POST", {
        type: "torrent",
        magnet: release.magnet,
        name: release.title,
      });
      setAdded((s) => ({ ...s, [release.id]: true }));
      say(res.detail || "Added audiobook to TorBox.");
      void library.reload(true);
    } catch (cause) {
      say(messageFrom(cause, "Couldn't add audiobook to TorBox."));
    } finally {
      setAdding((s) => ({ ...s, [release.id]: false }));
    }
  }

  return (
    <Tinted album={lit}>
      <BackHeader title={book.title} />
      <div className="hero">
        <Cover album={lit} />
        <h1>{book.title}</h1>
        {book.author && <p className="hero-artist">{book.author}</p>}
        <p className="hero-detail">{["Audiobook", book.year].filter(Boolean).join(", ")}</p>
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
            className="capsule"
            disabled={!best?.magnet || Boolean(best && (adding[best.id] || added[best.id]))}
            onClick={() => {
              if (!best) return;
              tap();
              void addRelease(best);
            }}
          >
            {best && added[best.id] ? <CheckIcon /> : <PlusIcon />}
            {best && added[best.id]
              ? "Added to library"
              : best && adding[best.id]
                ? "Adding…"
                : best
                  ? best.cached
                    ? "Add audiobook (Instant)"
                    : "Add audiobook"
                  : loading
                    ? "Checking TorBox…"
                    : "No TorBox release found"}
          </button>
        )}
      </div>

      {loading && <Loading>Finding audiobook releases…</Loading>}
      {error && <p className="problem" role="alert">{error}</p>}

      {torrents.length > 0 && (
        <Section title={`TorBox releases (${torrents.length})`}>
          <div className="lines">
            {torrents.slice(0, 15).map((release) => {
              const isAdded = Boolean(added[release.id]);
              const isAdding = Boolean(adding[release.id]);
              return (
                <Row
                  key={release.id}
                  icon={<BookIcon />}
                  title={release.title}
                  detail={[release.cached ? "Instant" : null, release.format, formatBytes(release.sizeBytes), `${release.seeders} seeders`].filter(Boolean).join(" · ")}
                  value={isAdded ? "Added" : isAdding ? "Adding…" : "Add"}
                  disabled={!release.magnet || isAdded || isAdding}
                  onClick={() => {
                    tap();
                    void addRelease(release);
                  }}
                />
              );
            })}
          </div>
        </Section>
      )}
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
