import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { activeChapterIndex, formatTime, useChapters } from "../web/useChapters";
import type { QueuedSong } from "../web/useQueue";
import { addBookmark } from "./audiobookPrefs";
import { useShared } from "./context";
import { useTint } from "./covers";
import { brighten, Halo } from "./Halo";
import { AirPlayIcon, BookIcon, CloseIcon, DownIcon, HeartFullIcon, HeartIcon, ListIcon, MoonIcon, MoreIcon, NextIcon, PauseIcon, PlayIcon, PreviousIcon, QueueIcon, RepeatIcon, RepeatOneIcon, ShuffleIcon, WishIcon } from "./icons";
import { albumRoute, SleepSheet, SongSheet, SpeedSheet } from "./menus";
import { calm, onDrag, project, rubberband, spring } from "./motion";
import { native, type Repeat } from "./native";
import { moved, Reorder } from "./Reorder";
import { Chapters } from "./screens/AlbumScreen";
import { Bars, songsOf } from "./songs";
import { ACCENTS } from "./theme";
import { clockNow, useClock, type PhonePlayer } from "./usePhonePlayer";
import { Cover, Round, tap } from "./ui";

interface Props {
  isOpen: boolean;
  onOpen(isOpen: boolean): void;
}

/** The card above the tabs, and the full-screen player it opens into. */
export function NowPlaying({ isOpen, onOpen }: Props) {
  const { player } = useShared();
  const full = useRef<HTMLDivElement>(null);
  const mini = useRef<HTMLDivElement>(null);
  /** How far the full player is from its place: 0 is open and 1 is out of sight. */
  const away = useRef(1);
  const flick = useRef(0);
  const stop = useRef(() => {});
  const song = player.song;
  const has = song !== null;

  const place = useCallback((value: number) => {
    away.current = value;
    const element = full.current!;
    element.style.visibility = value >= 1 ? "hidden" : "visible";
    if (calm()) element.style.opacity = String(1 - value);
    else element.style.transform = `translateY(${value * 100}%)`;
    if (mini.current) mini.current.style.opacity = String(Math.min(1, Math.max(0, value * 3 - 2)));
  }, []);

  const settle = useCallback(
    (to: 0 | 1, velocity: number) => {
      stop.current();
      stop.current = spring({ from: away.current, to, velocity, response: 0.4, onMove: (value) => place(Math.max(-0.02, value)) });
    },
    [place],
  );

  useLayoutEffect(() => {
    if (!has) return;
    settle(isOpen ? 0 : 1, flick.current);
    flick.current = 0;
  }, [isOpen, has, settle]);

  // The card pulls the player up, and the top of the player pulls it back down.
  useEffect(() => {
    if (!mini.current) return;
    return onDrag(mini.current, {
      axis: "y",
      direction: -1,
      onStart: () => stop.current(),
      onMove: (y) => place(Math.min(1, Math.max(0, 1 + y / innerHeight))),
      onEnd(y, velocity) {
        if (-(y + project(velocity)) > innerHeight * 0.35) {
          flick.current = velocity / innerHeight;
          onOpen(true);
        } else settle(1, velocity / innerHeight);
      },
    });
  }, [has, onOpen, place, settle]);

  useEffect(() => {
    if (!full.current) return;
    return onDrag(full.current, {
      axis: "y",
      direction: 1,
      canStart: (event) => (event.target as Element).closest("[data-scroll], .scrubber") === null,
      onStart: () => stop.current(),
      onMove: (y) => place((y < 0 ? rubberband(y, 120) : y) / innerHeight),
      onEnd(y, velocity) {
        if (y + project(velocity) > innerHeight * 0.4) {
          flick.current = velocity / innerHeight;
          onOpen(false);
        } else settle(0, velocity / innerHeight);
      },
    });
  }, [has, onOpen, place, settle]);

  if (!song) return null;
  return (
    <>
      <div ref={mini} className="mini" inert={isOpen}>
        <Mini song={song} onOpen={() => onOpen(true)} />
      </div>
      <div ref={full} className="full" role="dialog" aria-modal="true" aria-label="Now playing" inert={!isOpen}>
        <Full song={song} isOpen={isOpen} onClose={() => onOpen(false)} />
      </div>
    </>
  );
}

function Mini({ song, onOpen }: { song: QueuedSong; onOpen(): void }) {
  const { player } = useShared();
  const { album, track } = song;
  const { time, duration } = useClock();
  return (
    <>
      <button type="button" className="mini-main" aria-label={`Open the player. ${track.title} by ${album.artist ?? album.title}`} onClick={onOpen}>
        <Cover album={album} />
        <span className="song-text">
          <strong>{track.title}</strong>
          <span>{player.error ? "Couldn't play this" : (album.artist ?? album.title)}</span>
        </span>
      </button>
      <PlayButton player={player} />
      <Round label="Next" disabled={player.upcoming.length === 0 && player.repeat !== "all"} onClick={player.next}>
        <NextIcon />
      </Round>
      <span className="mini-line" aria-hidden="true">
        <span style={{ transform: `scaleX(${duration > 0 ? Math.min(1, time / duration) : 0})` }} />
      </span>
    </>
  );
}

function PlayButton({ player, className = "" }: { player: PhonePlayer; className?: string }) {
  return (
    <Round
      label={player.playing ? "Pause" : "Play"}
      className={`${className}${player.playing && player.loading ? " waiting" : ""}`}
      onClick={() => {
        tap();
        player.toggle();
      }}
    >
      {player.playing ? <PauseIcon /> : <PlayIcon />}
    </Round>
  );
}

const NEXT_REPEAT: Record<Repeat, Repeat> = { off: "all", all: "one", one: "off" };
const REPEATS: Record<Repeat, string> = { off: "Repeat is off", all: "Repeating the queue", one: "Repeating this song" };

function Full({ song, isOpen, onClose }: { song: QueuedSong; isOpen: boolean; onClose(): void }) {
  const { accent, albums, nav, personal, player, say, showSheet } = useShared();
  const { album, track } = song;
  const [panel, setPanel] = useState<"queue" | "chapters" | null>(null);
  const isBook = album.kind === "audiobook";
  const { chapters } = useChapters(isOpen ? track : null);
  const hasChapters = chapters.length > 0 || (isBook && album.tracks.length > 1);
  const tint = brighten(useTint(album));
  const isLiked = personal.favourites?.includes(track.id) ?? false;
  const showing = panel === "chapters" && !hasChapters ? null : panel;

  return (
    <div className="full-inside" style={tint ? ({ "--accent": tint } as React.CSSProperties) : undefined}>
      <Halo color={tint || ACCENTS[accent]} />
      <header className="full-top">
        <Round label="Close the player" onClick={onClose}>
          <DownIcon />
        </Round>
        <span className="grab" aria-hidden="true" />
        <Round label="More for this song" aria-haspopup="dialog" onClick={() => showSheet(<SongSheet song={song} />)}>
          <MoreIcon />
        </Round>
      </header>

      {showing ? (
        <div className="full-panel" key={showing}>{showing === "queue" ? <Queue /> : <ChapterPanel song={song} chapters={chapters} />}</div>
      ) : (
        <div className={`full-art${player.playing ? "" : " resting"}`}>
          <Cover key={album.id} album={album} />
        </div>
      )}

      <div className="full-names">
        <div className="song-text">
          <strong>{track.title}</strong>
          <button
            type="button"
            onClick={() => {
              onClose();
              nav.go(albumRoute(album, albums));
            }}
          >
            {isBook && album.tracks.length > 1 ? album.title : (album.artist ?? album.title)}
          </button>
          {chapters.length > 0 && <ChapterName chapters={chapters} />}
        </div>
        <Round
          label={`Like ${track.title}`}
          on={isLiked}
          className="heart"
          disabled={!personal.favourites}
          onClick={() => {
            tap();
            void personal.toggleFavourite(song);
          }}
        >
          {isLiked ? <HeartFullIcon /> : <HeartIcon />}
        </Round>
      </div>
      {player.error && <p className="problem" role="alert">{player.error}</p>}

      <Scrubber player={player} />

      <div className="full-controls">
        {isBook ? (
          <SkipButton by={-15} player={player} />
        ) : (
          <Round label="Shuffle" on={player.isShuffled} className="toggle" onClick={() => { tap(); player.toggleShuffle(); }}>
            <ShuffleIcon />
          </Round>
        )}
        <Round label="Previous" className="step" onClick={() => { tap(); player.previous(); }}>
          <PreviousIcon />
        </Round>
        <PlayButton player={player} className="main-play" />
        <Round label="Next" className="step" disabled={player.upcoming.length === 0 && player.repeat !== "all"} onClick={() => { tap(); player.next(); }}>
          <NextIcon />
        </Round>
        {isBook ? (
          <SkipButton by={30} player={player} />
        ) : (
          <Round label={REPEATS[player.repeat]} on={player.repeat !== "off"} className="toggle" onClick={() => { tap(); player.setRepeat(NEXT_REPEAT[player.repeat]); }}>
            {player.repeat === "one" ? <RepeatOneIcon /> : <RepeatIcon />}
          </Round>
        )}
      </div>

      <footer className="full-bottom">
        <Round label="Sleep timer" on={player.sleep !== null} className="toggle" aria-haspopup="dialog" onClick={() => showSheet(<SleepSheet chapterEnd={endOfChapter(chapters)} />)}>
          <MoonIcon />
        </Round>
        <button type="button" className={`speed${player.rate === 1 ? "" : " changed"}`} aria-haspopup="dialog" aria-label={`Speed, ${player.rate} times`} onClick={() => showSheet(<SpeedSheet />)}>
          {player.rate}×
        </button>
        <Round label="Speakers and headphones" onClick={() => void native.showOutputs()}>
          <AirPlayIcon />
        </Round>
        {isBook && (
          <Round
            label="Save bookmark"
            onClick={() => {
              tap();
              const now = clockNow().time;
              const chTitle = chapters.length > 0 ? chapters[activeChapterIndex(chapters, now)]?.title : null;
              addBookmark({
                albumId: album.id,
                trackId: track.id,
                time: now,
                label: chTitle || track.title || `Bookmark at ${formatTime(now)}`,
              });
              say(`Saved bookmark at ${formatTime(now)}.`);
            }}
          >
            <WishIcon />
          </Round>
        )}
        {isBook && (
          <Round
            label="Read along"
            onClick={() => {
              tap();
              onClose();
              nav.go({ page: "read", id: album.id });
            }}
          >
            <BookIcon />
          </Round>
        )}
        {hasChapters && (
          <Round label="Chapters" on={showing === "chapters"} className="toggle" onClick={() => setPanel(showing === "chapters" ? null : "chapters")}>
            <ListIcon />
          </Round>
        )}
        <Round label="Queue" on={showing === "queue"} className="toggle" onClick={() => setPanel(showing === "queue" ? null : "queue")}>
          <QueueIcon />
        </Round>
      </footer>
    </div>
  );
}

type ChapterList = ReturnType<typeof useChapters>["chapters"];

/** When the chapter that's playing finishes, or null when there are none or it's the last. */
function endOfChapter(chapters: ChapterList): number | null {
  if (chapters.length === 0) return null;
  return chapters[activeChapterIndex(chapters, clockNow().time) + 1]?.startTime ?? null;
}

function ChapterName({ chapters }: { chapters: ChapterList }) {
  const { time } = useClock();
  return <span>{chapters[activeChapterIndex(chapters, time)]?.title}</span>;
}

function SkipButton({ by, player }: { by: number; player: PhonePlayer }) {
  const { time, duration } = useClock();
  const seconds = Math.abs(by);
  return (
    <Round
      label={by < 0 ? `Back ${seconds} seconds` : `Forward ${seconds} seconds`}
      className="skip"
      onClick={() => {
        tap();
        player.seek(Math.max(0, Math.min(duration || Infinity, time + by)));
      }}
    >
      <svg viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <g transform={by > 0 ? "matrix(-1 0 0 1 32 0)" : undefined}>
          <path d="M9.5 7.3A11 11 0 1 0 16 5.2M9.5 7.3V2.8M9.5 7.3H14" />
        </g>
        <text x="16" y="20" textAnchor="middle" fill="currentColor" stroke="none" fontSize="9.5" fontWeight="700">{seconds}</text>
      </svg>
    </Round>
  );
}

/** Drag anywhere along it. The song moves when the finger lifts. */
function Scrubber({ player }: { player: PhonePlayer }) {
  const { time, duration } = useClock();
  const [held, setHeld] = useState<number | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const at = Math.min(held ?? time, duration || Infinity);
  const share = duration > 0 ? at / duration : 0;

  const from = (x: number) => {
    const box = bar.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (x - box.left) / box.width)) * duration;
  };

  function press(event: KeyboardEvent) {
    const by = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5 }[event.key];
    if (!by || !duration) return;
    event.preventDefault();
    player.seek(Math.max(0, Math.min(duration, time + by)));
  }

  return (
    <div className="scrub">
      <div
        ref={bar}
        className={`scrubber${held === null ? "" : " held"}`}
        role="slider"
        tabIndex={0}
        aria-label="Position"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(at)}
        aria-valuetext={`${formatTime(at)} of ${formatTime(duration)}`}
        onKeyDown={press}
        onPointerDown={(event) => {
          if (!duration) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          setHeld(from(event.clientX));
        }}
        onPointerMove={(event) => held !== null && setHeld(from(event.clientX))}
        onPointerUp={() => {
          if (held !== null) player.seek(held);
          setHeld(null);
        }}
        onPointerCancel={() => setHeld(null)}
      >
        <span className="scrub-line">
          <span style={{ width: `${share * 100}%` }} />
        </span>
      </div>
      <div className="scrub-times">
        <span>{formatTime(at)}</span>
        <span>{duration > 0 ? `-${formatTime(duration - at)}` : ""}</span>
      </div>
    </div>
  );
}

function Queue() {
  const { player } = useShared();
  const { song, upcoming } = player;
  return (
    <>
      <div className="panel-top">
        <h2>Playing next</h2>
        {upcoming.length > 0 && (
          <button type="button" className="plain" onClick={() => player.setUpcoming(() => [])}>Clear</button>
        )}
      </div>
      <div className="panel-list" data-scroll>
        {song && (
          <div className="queue-row now">
            <Cover album={song.album} />
            <span className="song-text">
              <strong>{song.track.title}</strong>
              <span>{song.album.artist ?? song.album.title}</span>
            </span>
            <Bars moving={player.playing} />
          </div>
        )}
        {upcoming.length === 0 && <p className="note">Nothing after this. Open the menu beside any song to add it here.</p>}
        <Reorder items={upcoming} keyOf={(item) => item.key} nameOf={(item) => item.track.title} onMove={(from, to) => player.setUpcoming((songs) => moved(songs, from, to))}>
          {(item) => (
            <div className="queue-row">
              <button type="button" className="song-main" onClick={() => player.jump(item.key)}>
                <Cover album={item.album} />
                <span className="song-text">
                  <strong>{item.track.title}</strong>
                  <span>{item.album.artist ?? item.album.title}</span>
                </span>
              </button>
              <Round label={`Remove ${item.track.title} from the queue`} onClick={() => player.setUpcoming((songs) => songs.filter((other) => other.key !== item.key))}>
                <CloseIcon />
              </Round>
            </div>
          )}
        </Reorder>
      </div>
    </>
  );
}

function ChapterPanel({ song, chapters }: { song: QueuedSong; chapters: ChapterList }) {
  const { player } = useShared();
  const { album, track } = song;
  const songs = songsOf(album);
  return (
    <>
      <div className="panel-top">
        <h2>{chapters.length > 0 ? "Chapters" : "Parts"}</h2>
      </div>
      <div className="panel-list" data-scroll>
        {chapters.length > 0 ? (
          <Chapters
            chapters={chapters}
            isCurrent
            isPlaying={player.playing}
            onOpen={(time) => {
              player.seek(time);
              if (!player.playing) player.toggle();
            }}
          />
        ) : (
          <ol className="songs numbered">
            {songs.map((part, index) => (
              <li key={part.track.id} className="song">
                <button type="button" className="song-main" disabled={!part.track.playable} aria-current={part.track.id === track.id || undefined} onClick={() => player.play(songs, part, `album/${album.id}`)}>
                  <span className="song-number">{part.track.id === track.id ? <Bars moving={player.playing} /> : (part.track.number ?? index + 1)}</span>
                  <span className="song-text">
                    <strong>{part.track.title}</strong>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>
    </>
  );
}
