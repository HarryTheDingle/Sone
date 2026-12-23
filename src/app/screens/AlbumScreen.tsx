import { useState, type ReactNode } from "react";
import type { Album } from "../../shared/types";
import { activeChapterIndex, formatTime, useChapters } from "../../web/useChapters";
import { loadBookmarks, removeBookmark, resumeTimeWithRewind, type Bookmark } from "../audiobookPrefs";
import { useShared } from "../context";
import { useTint } from "../covers";
import { brighten, Halo } from "../Halo";
import { BookIcon, CheckIcon, DownloadIcon, MoreIcon, PlayIcon, TrashIcon, WishIcon } from "../icons";
import { AlbumSheet } from "../menus";
import { Bars, PlayBar, playableAlbum, songCount, SongRow, songsOf } from "../songs";
import { ACCENTS } from "../theme";
import { clockNow, useClock } from "../usePhonePlayer";
import { bestVersion } from "../useSaved";
import { BackHeader, Cover, count, Empty, Loading, Ring, Round, Section, Segments, tap } from "../ui";

export function AlbumScreen({ id }: { id: string }) {
  const { albums, library } = useShared();
  const album = albums.find((other) => other.id === id);
  if (album) return <AlbumPage album={album} />;
  return (
    <Unlit>
      <BackHeader title="Album" />
      {library.loading ? <Loading /> : <Empty title="This album isn't in your library any more" />}
    </Unlit>
  );
}

function AlbumPage({ album: whole }: { album: Album }) {
  const { nav, placeOf, player, saved, showSheet } = useShared();
  const [version, setVersion] = useState(() => bestVersion(whole, saved.files));
  const album = playableAlbum(whole, version);
  const isBook = album.kind === "audiobook";
  const songs = songsOf(album);
  const source = `album/${album.id}`;
  const discs = new Set(album.tracks.map((track) => track.disc)).size;

  // A book in a single file has its chapters inside it.
  const only = album.tracks.length === 1 ? album.tracks[0]! : null;
  const { chapters, loading: findingChapters } = useChapters(only);

  const place = isBook ? placeOf(album.id) : null;
  const resumed = place && place.time > 0 ? songs.find((song) => song.track.id === place.trackId) : undefined;
  const isCurrent = player.song?.album.id === album.id;
  const [bookmarks, setBookmarks] = useState<Bookmark[]>(() => (isBook ? loadBookmarks(album.id) : []));

  return (
    <Tinted album={album}>
      <BackHeader title={album.title}>
        <SaveButton album={album} />
        <Round label="More for this album" aria-haspopup="dialog" onClick={() => showSheet(<AlbumSheet album={album} />)}>
          <MoreIcon />
        </Round>
      </BackHeader>
      <div className="hero">
        <Cover album={album} />
        <h1>{album.title}</h1>
        {album.artist ? (
          <button type="button" className="hero-artist" onClick={() => nav.go({ page: "artist", name: album.artist! })}>
            {album.artist}
          </button>
        ) : (
          <p className="hero-artist">{isBook ? "Audiobook" : "Unknown artist"}</p>
        )}
        <p className="hero-detail">
          {[album.year, chapters.length > 0 ? count(chapters.length, "chapter") : songCount(album), formatOf(album)].filter(Boolean).join(", ")}
        </p>
      </div>

      {resumed && place && !isCurrent ? (
        <div className="play-bar">
          <button
            type="button"
            className="capsule"
            onClick={() => {
              tap();
              player.play(songs, resumed, source, resumeTimeWithRewind(place.time));
            }}
          >
            <PlayIcon />
            <span className="capsule-stack">
              <span>Resume</span>
              <span className="capsule-sub">{formatTime(place.time)}</span>
            </span>
          </button>
          <button type="button" className="capsule quiet" onClick={() => player.play(songs, songs[0]!, source)}>
            Start again
          </button>
        </div>
      ) : (
        <PlayBar songs={songs} source={source} />
      )}

      {isBook && (
        <div className="play-bar second">
          <button
            type="button"
            className="capsule quiet small"
            onClick={() => {
              tap();
              nav.go({ page: "read", id: album.id });
            }}
          >
            <BookIcon />
            {album.epubUrl ? "Read along" : "Read along · Get EPUB"}
          </button>
        </div>
      )}

      {isBook && bookmarks.length > 0 && (
        <Section title="Bookmarks">
          <ol className="songs">
            {bookmarks.map((bm) => {
              const target = songs.find((s) => s.track.id === bm.trackId) ?? songs[0];
              return (
                <li key={bm.id}>
                  <div className="song">
                    <button
                      type="button"
                      className="song-main"
                      onClick={() => {
                        if (!target) return;
                        tap();
                        player.play(songs, target, source, bm.time);
                      }}
                    >
                      <span className="song-number"><WishIcon /></span>
                      <span className="song-text">
                        <strong>{bm.label}</strong>
                      </span>
                      <span className="song-time">{formatTime(bm.time)}</span>
                    </button>
                    <Round
                      label="Delete bookmark"
                      onClick={() => {
                        tap();
                        setBookmarks(removeBookmark(album.id, bm.id));
                      }}
                    >
                      <TrashIcon />
                    </Round>
                  </div>
                </li>
              );
            })}
          </ol>
        </Section>
      )}

      {whole.versions && whole.versions.length > 1 && (
        <Segments
          label="Which copy to play"
          options={whole.versions.map((other, index) => ({ value: String(index), label: other.format }))}
          value={String(version)}
          onChange={(value) => setVersion(Number(value))}
        />
      )}

      {findingChapters && <Loading>Finding chapters…</Loading>}
      {chapters.length > 0 ? (
        <Chapters
          chapters={chapters}
          isCurrent={isCurrent}
          isPlaying={player.playing}
          onOpen={(time) => {
            if (!isCurrent) return player.play(songs, songs[0]!, source, time);
            player.seek(time);
            if (!player.playing) player.toggle();
          }}
        />
      ) : (
        <ol className="songs numbered">
          {songs.map((song, index) => (
            <li key={song.track.id}>
              {discs > 1 && song.track.disc !== songs[index - 1]?.track.disc && <h2>Disc {song.track.disc}</h2>}
              <SongRow song={song} number={song.track.number ?? index + 1} onPlay={() => player.play(songs, song, source)} />
            </li>
          ))}
        </ol>
      )}
    </Tinted>
  );
}

/** A page lit in the colour of its cover. */
export function Tinted({ album, children }: { album: Album; children: ReactNode }) {
  const { accent } = useShared();
  const tint = brighten(useTint(album));
  return (
    <div className="tinted" style={tint ? ({ "--accent": tint } as React.CSSProperties) : undefined}>
      <Halo color={tint || ACCENTS[accent]} />
      <div className="page" data-scroll>{children}</div>
    </div>
  );
}

/** The same page before it's known what's on it. */
export function Unlit({ children }: { children: ReactNode }) {
  const { accent } = useShared();
  return (
    <>
      <Halo color={ACCENTS[accent]} />
      <div className="page" data-scroll>{children}</div>
    </>
  );
}

const formatOf = (album: Album) => {
  const formats = new Set(album.tracks.map((track) => track.format.toUpperCase()));
  return formats.size === 1 ? [...formats][0] : null;
};

interface ChaptersProps {
  chapters: { title: string; startTime: number }[];
  isCurrent: boolean;
  isPlaying: boolean;
  onOpen(time: number): void;
}

export function Chapters({ chapters, isCurrent, isPlaying, onOpen }: ChaptersProps) {
  useClock();
  const now = isCurrent ? activeChapterIndex(chapters, clockNow().time) : -1;
  return (
    <ol className="songs numbered">
      {chapters.map((chapter, index) => (
        <li key={`${chapter.startTime}-${index}`}>
          <div className="song">
            <button
              type="button"
              className="song-main"
              aria-current={index === now || undefined}
              onClick={() => {
                tap();
                onOpen(chapter.startTime);
              }}
            >
              <span className="song-number">{index === now ? <Bars moving={isPlaying} /> : index + 1}</span>
              <span className="song-text">
                <strong>{chapter.title}</strong>
              </span>
              <span className="song-time">{formatTime(chapter.startTime)}</span>
            </button>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Saves an album to the phone, shows how far it's got, and says when it's there. */
function SaveButton({ album }: { album: Album }) {
  const { saved, say } = useShared();
  const state = saved.stateOf(album.tracks);
  if (state.kind === "saved") {
    return (
      <Round label="Saved to this phone" on onClick={() => say("It's on this phone. Remove it from the menu beside this.")}>
        <CheckIcon />
      </Round>
    );
  }
  if (state.kind === "saving") {
    return (
      <Round label={`Saving, ${Math.round(state.progress * 100)}%. Press to stop.`} onClick={() => saved.cancel(album.tracks)}>
        <Ring progress={state.progress} />
      </Round>
    );
  }
  return (
    <Round
      label="Save to this phone"
      onClick={() => {
        tap();
        saved.save(album.tracks);
        say("Saving to this phone. It carries on if you leave the app.");
      }}
    >
      <DownloadIcon />
    </Round>
  );
}
