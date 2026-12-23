import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { locateByChapterProgress, locateByProgress, parseEpub, progressOfLocation } from "../../shared/epub";
import type { AddDownloadResult, Album, EpubBook, TorrentRelease } from "../../shared/types";
import { activeChapterIndex, formatTime, useChapters } from "../../web/useChapters";
import { request } from "../../web/useLibrary";
import { useLoaded } from "../../web/useLoaded";
import { addBookmark, resumeTimeWithRewind } from "../audiobookPrefs";
import { useShared } from "../context";
import {
  loadCachedBook,
  loadReaderPrefs,
  loadSyncOffset,
  removeCachedBook,
  saveCachedBook,
  saveReaderPrefs,
  saveSyncOffset,
  type ReaderPrefs,
  type ReaderTheme,
} from "../epubCache";
import { BackIcon, BookIcon, ListIcon, PauseIcon, PlayIcon, TrashIcon } from "../icons";
import { songsOf } from "../songs";
import { Empty, Loading, Round, tap } from "../ui";
import { useClock } from "../usePhonePlayer";
import { Unlit } from "./AlbumScreen";

const NEXT_THEME: Record<ReaderTheme, ReaderTheme> = { dark: "sepia", sepia: "light", light: "dark" };
const THEME_LABEL: Record<ReaderTheme, string> = { dark: "Dark", sepia: "Sepia", light: "Light" };

export function ReadScreen({ id }: { id: string }) {
  const { albums, library } = useShared();
  const album = albums.find((other) => other.id === id);
  if (album) return <Reader album={album} />;
  return (
    <Unlit>
      <header className="back-bar">
        <BackButton />
        <span>Read along</span>
      </header>
      {library.loading ? <Loading /> : <Empty title="This audiobook isn't in your library any more" />}
    </Unlit>
  );
}

function BackButton() {
  const { nav } = useShared();
  return (
    <Round label="Back" onClick={nav.back}>
      <BackIcon />
    </Round>
  );
}

function Reader({ album }: { album: Album }) {
  const { library, placeOf, player, say } = useShared();
  const [book, setBook] = useState<EpubBook | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncOn, setSyncOn] = useState(true);
  const [syncOffset, setSyncOffset] = useState(() => loadSyncOffset(album.id));
  const [chapterIndex, setChapterIndex] = useState(0);
  const [selectedParagraph, setSelectedParagraph] = useState<{ chapter: number; paragraph: number } | null>(null);
  const [showToc, setShowToc] = useState(false);
  const [prefs, setPrefs] = useState<ReaderPrefs>(() => loadReaderPrefs());
  const fileInput = useRef<HTMLInputElement>(null);
  const activeParaRef = useRef<HTMLParagraphElement | null>(null);
  const lastScrolledKey = useRef<string>("");

  const songs = useMemo(() => songsOf(album), [album]);
  const only = album.tracks.length === 1 ? album.tracks[0]! : null;
  const { chapters: audioChapters } = useChapters(only);
  const source = `album/${album.id}`;
  const isCurrent = player.song?.album.id === album.id;
  const clock = useClock();
  const savedPlace = placeOf(album.id);

  // Load EPUB from IndexedDB cache first, then from TorBox if linked.
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    (async () => {
      const cached = await loadCachedBook(album.id);
      if (!alive) return;
      if (cached) {
        setBook(cached);
        setLoading(false);
        return;
      }
      if (!album.epubUrl) {
        setBook(null);
        setLoading(false);
        return;
      }
      try {
        const parsed = await request<EpubBook>(
          `/api/epub/parse?path=${encodeURIComponent(album.epubUrl)}`,
          "Couldn't open the EPUB.",
        );
        if (!alive) return;
        setBook(parsed);
        void saveCachedBook(album.id, parsed);
      } catch (err) {
        if (!alive) return;
        setError(err instanceof Error ? err.message : "Couldn't open the EPUB.");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [album.id, album.epubUrl]);

  // Compute current audiobook progress (0..1) across single-file or multi-part audiobooks.
  const audioProgress = useMemo(() => {
    const totalTracks = Math.max(1, songs.length);
    if (isCurrent) {
      const idx = Math.max(0, songs.findIndex((s) => s.track.id === player.song?.track.id));
      const trackFrac = clock.duration > 0 ? Math.max(0, Math.min(1, clock.time / clock.duration)) : 0;
      return (idx + trackFrac) / totalTracks;
    }
    if (savedPlace && savedPlace.duration > 0) {
      const idx = Math.max(0, songs.findIndex((s) => s.track.id === savedPlace.trackId));
      const trackFrac = Math.max(0, Math.min(1, savedPlace.time / savedPlace.duration));
      return (idx + trackFrac) / totalTracks;
    }
    return 0;
  }, [isCurrent, songs, player.song?.track.id, clock.time, clock.duration, savedPlace]);

  const syncedPos = useMemo(() => {
    if (!book) return { chapterIndex: 0, paragraphIndex: 0 };
    // When user hasn't set a manual offset, try chapter-aware matching first for M4B or multi-track books.
    if (Math.abs(syncOffset) < 0.001) {
      const time = isCurrent ? clock.time : (savedPlace?.time ?? 0);
      const duration = isCurrent ? clock.duration : (savedPlace?.duration ?? 0);
      if (audioChapters.length > 0 && duration > 0) {
        const idx = activeChapterIndex(audioChapters, time);
        const start = audioChapters[idx]?.startTime ?? 0;
        const end = audioChapters[idx + 1]?.startTime ?? duration;
        const within = end > start ? (time - start) / (end - start) : 0;
        const matched = locateByChapterProgress(book, audioChapters[idx]?.title ?? null, within);
        if (matched) return matched;
      } else if (songs.length > 1 && duration > 0) {
        const activeSong = isCurrent
          ? player.song
          : songs.find((s) => s.track.id === savedPlace?.trackId) ?? songs[0];
        const matched = locateByChapterProgress(book, activeSong?.track.title ?? null, time / duration);
        if (matched) return matched;
      }
    }
    return locateByProgress(book, Math.max(0, Math.min(1, audioProgress + syncOffset)));
  }, [book, audioProgress, syncOffset, isCurrent, clock.time, clock.duration, savedPlace, audioChapters, songs, player.song]);

  // Keep visible chapter & scroll position synced when Sync is enabled.
  useEffect(() => {
    if (!book || !syncOn) return;
    if (chapterIndex !== syncedPos.chapterIndex) {
      setChapterIndex(syncedPos.chapterIndex);
    }
    const key = `${syncedPos.chapterIndex}:${syncedPos.paragraphIndex}`;
    if (lastScrolledKey.current !== key) {
      lastScrolledKey.current = key;
      requestAnimationFrame(() => {
        activeParaRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    }
  }, [book, syncOn, syncedPos.chapterIndex, syncedPos.paragraphIndex, chapterIndex]);

  const updatePrefs = useCallback((next: ReaderPrefs) => {
    setPrefs(next);
    saveReaderPrefs(next);
  }, []);

  const handleImportFile = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      setLoading(true);
      setError(null);
      try {
        const parsed = await parseEpub(await file.arrayBuffer());
        await saveCachedBook(album.id, parsed);
        setBook(parsed);
        say(`Loaded "${parsed.title}" for Read Along.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Couldn't read that EPUB file.";
        setError(msg);
        say(msg);
      } finally {
        setLoading(false);
      }
    },
    [album.id, say],
  );

  const handlePlayToggle = useCallback(() => {
    tap();
    if (isCurrent) {
      player.toggle();
      return;
    }
    const resumeSong =
      savedPlace && savedPlace.time > 0
        ? songs.find((s) => s.track.id === savedPlace.trackId) ?? songs[0]!
        : songs[0]!;
    player.play(songs, resumeSong, source, resumeTimeWithRewind(savedPlace?.time ?? 0));
  }, [isCurrent, player, savedPlace, songs, source]);

  const handleSkip = useCallback(
    (delta: number) => {
      tap();
      if (!isCurrent) {
        handlePlayToggle();
        return;
      }
      player.seek(Math.max(0, Math.min(clock.duration || Infinity, clock.time + delta)));
    },
    [isCurrent, handlePlayToggle, player, clock.duration, clock.time],
  );

  const syncTextToHere = useCallback(
    (chIdx: number, pIdx: number) => {
      if (!book) return;
      tap();
      const textFrac = progressOfLocation(book, chIdx, pIdx);
      const nextOffset = Math.max(-0.5, Math.min(0.5, textFrac - audioProgress));
      setSyncOffset(nextOffset);
      saveSyncOffset(album.id, nextOffset);
      setSyncOn(true);
      setSelectedParagraph(null);
      say("Synced text to current audio position.");
    },
    [book, audioProgress, album.id, say],
  );

  const jumpAudioToHere = useCallback(
    (chIdx: number, pIdx: number) => {
      if (!book) return;
      tap();
      const textFrac = progressOfLocation(book, chIdx, pIdx);
      const targetAudioFrac = Math.max(0, Math.min(0.999, textFrac - syncOffset));
      const totalTracks = Math.max(1, songs.length);
      const scaled = targetAudioFrac * totalTracks;
      const trackIdx = Math.min(totalTracks - 1, Math.floor(scaled));
      const withinTrack = scaled - trackIdx;
      const targetSong = songs[trackIdx] ?? songs[0]!;
      const estDuration =
        isCurrent && player.song?.track.id === targetSong.track.id && clock.duration > 0
          ? clock.duration
          : savedPlace?.duration ?? 0;

      if (isCurrent && player.song?.track.id === targetSong.track.id && estDuration > 0) {
        player.seek(withinTrack * estDuration);
        if (!player.playing) player.toggle();
      } else {
        player.play(songs, targetSong, source, estDuration > 0 ? withinTrack * estDuration : 0);
      }
      setSyncOn(true);
      setSelectedParagraph(null);
      say("Jumped audio to this paragraph.");
    },
    [book, syncOffset, songs, isCurrent, player, clock.duration, savedPlace?.duration, source, say],
  );

  const clearBook = useCallback(async () => {
    tap();
    await removeCachedBook(album.id);
    setBook(null);
    setSelectedParagraph(null);
    say("Removed local EPUB.");
  }, [album.id, say]);

  const hiddenPicker = (
    <input
      ref={fileInput}
      type="file"
      accept=".epub,application/epub+zip"
      style={{ display: "none" }}
      onChange={(e) => {
        void handleImportFile(e.target.files?.[0]);
        e.target.value = "";
      }}
    />
  );

  if (loading) {
    return (
      <Unlit>
        {hiddenPicker}
        <header className="back-bar">
          <BackButton />
          <span>{album.title}</span>
        </header>
        <Loading>Opening EPUB…</Loading>
      </Unlit>
    );
  }

  if (!book) {
    return (
      <Unlit>
        {hiddenPicker}
        <header className="back-bar">
          <BackButton />
          <span>Read along</span>
        </header>
        <EpubSetup
          album={album}
          error={error}
          onImport={() => fileInput.current?.click()}
          onAdded={() => {
            void library.reload(true);
          }}
        />
      </Unlit>
    );
  }

  const chapter = book.chapters[Math.min(chapterIndex, book.chapters.length - 1)]!;
  const displayTime = isCurrent ? clock.time : (savedPlace?.time ?? 0);
  const displayDuration = isCurrent ? clock.duration : (savedPlace?.duration ?? 0);

  return (
    <div className={`reader theme-${prefs.theme}`}>
      {hiddenPicker}
      <header className="reader-top">
        <BackButton />
        <button type="button" className="reader-chapter-btn" onClick={() => setShowToc((v) => !v)}>
          <strong>{chapter.title}</strong>
          <span>
            {chapterIndex + 1} / {book.chapters.length}
          </span>
        </button>
        <div className="reader-tools">
          <button
            type="button"
            className="reader-chip"
            aria-label="Smaller text"
            onClick={() => updatePrefs({ ...prefs, fontSize: Math.max(14, prefs.fontSize - 2) })}
          >
            A-
          </button>
          <button
            type="button"
            className="reader-chip"
            aria-label="Larger text"
            onClick={() => updatePrefs({ ...prefs, fontSize: Math.min(26, prefs.fontSize + 2) })}
          >
            A+
          </button>
          <button
            type="button"
            className="reader-chip"
            aria-label="Change reader theme"
            onClick={() => updatePrefs({ ...prefs, theme: NEXT_THEME[prefs.theme] })}
          >
            {THEME_LABEL[prefs.theme]}
          </button>
          <button
            type="button"
            className={`reader-chip${syncOn ? " active" : ""}`}
            onClick={() => {
              tap();
              setSyncOn((v) => !v);
            }}
          >
            {syncOn ? "Synced" : "Manual"}
          </button>
        </div>
      </header>

      {showToc ? (
        <div className="reader-toc" data-scroll>
          <div className="reader-toc-head">
            <h2>Chapters</h2>
            <button type="button" className="reader-chip" onClick={() => fileInput.current?.click()}>
              Replace EPUB
            </button>
            <Round label="Remove EPUB" onClick={() => void clearBook()}>
              <TrashIcon />
            </Round>
          </div>
          <ol className="reader-toc-list">
            {book.chapters.map((ch, idx) => (
              <li key={ch.id}>
                <button
                  type="button"
                  className={idx === chapterIndex ? "current" : undefined}
                  onClick={() => {
                    tap();
                    setSyncOn(false);
                    setChapterIndex(idx);
                    setShowToc(false);
                  }}
                >
                  <span>{ch.title}</span>
                  {idx === syncedPos.chapterIndex && <span className="reader-badge">Audio</span>}
                </button>
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <article
          className="reader-body"
          data-scroll
          style={{ fontSize: `${prefs.fontSize}px` }}
          onClick={() => {
            if (selectedParagraph) setSelectedParagraph(null);
          }}
        >
          <h2 className="reader-heading">{chapter.title}</h2>
          {chapter.paragraphs.map((text, pIdx) => {
            const isSyncedHere = syncOn && chapterIndex === syncedPos.chapterIndex && pIdx === syncedPos.paragraphIndex;
            const isSelected = selectedParagraph?.chapter === chapterIndex && selectedParagraph?.paragraph === pIdx;
            return (
              <p
                key={pIdx}
                ref={isSyncedHere ? activeParaRef : undefined}
                className={`reader-p${isSyncedHere ? " synced" : ""}${isSelected ? " selected" : ""}`}
                onClick={(e) => {
                  e.stopPropagation();
                  tap();
                  setSelectedParagraph(isSelected ? null : { chapter: chapterIndex, paragraph: pIdx });
                }}
              >
                {text}
              </p>
            );
          })}

          <div className="reader-nav">
            <button
              type="button"
              className="capsule quiet small"
              disabled={chapterIndex <= 0}
              onClick={() => {
                tap();
                setSyncOn(false);
                setChapterIndex((c) => Math.max(0, c - 1));
              }}
            >
              Previous chapter
            </button>
            <button
              type="button"
              className="capsule quiet small"
              disabled={chapterIndex >= book.chapters.length - 1}
              onClick={() => {
                tap();
                setSyncOn(false);
                setChapterIndex((c) => Math.min(book.chapters.length - 1, c + 1));
              }}
            >
              Next chapter
            </button>
          </div>
        </article>
      )}

      {selectedParagraph && (
        <div className="reader-sync-pill" role="toolbar" aria-label="Sync options">
          <button
            type="button"
            className="capsule small"
            onClick={() => syncTextToHere(selectedParagraph.chapter, selectedParagraph.paragraph)}
          >
            Sync text here
          </button>
          <button
            type="button"
            className="capsule quiet small"
            onClick={() => jumpAudioToHere(selectedParagraph.chapter, selectedParagraph.paragraph)}
          >
            Jump audio here
          </button>
        </div>
      )}

      <footer className="reader-audio">
        <button type="button" className="reader-skip" onClick={() => handleSkip(-15)}>
          -15s
        </button>
        <Round label={isCurrent && player.playing ? "Pause" : "Play"} className="reader-play" onClick={handlePlayToggle}>
          {isCurrent && player.playing ? <PauseIcon /> : <PlayIcon />}
        </Round>
        <button type="button" className="reader-skip" onClick={() => handleSkip(30)}>
          +30s
        </button>
        <span className="reader-time">
          {formatTime(displayTime)}
          {displayDuration > 0 ? ` / ${formatTime(displayDuration)}` : ""}
        </span>
        <Round
          label="Save bookmark"
          onClick={() => {
            tap();
            const activeTrackId = (isCurrent ? player.song?.track.id : savedPlace?.trackId) ?? songs[0]?.track.id ?? "";
            addBookmark({
              albumId: album.id,
              trackId: activeTrackId,
              time: displayTime,
              label: chapter.title || `Bookmark at ${formatTime(displayTime)}`,
            });
            say(`Saved bookmark at ${formatTime(displayTime)}.`);
          }}
        >
          <BookIcon />
        </Round>
        <Round label="Chapters" onClick={() => setShowToc((v) => !v)}>
          <ListIcon />
        </Round>
      </footer>
    </div>
  );
}

function EpubSetup({
  album,
  error,
  onImport,
  onAdded,
}: {
  album: Album;
  error: string | null;
  onImport(): void;
  onAdded(): void;
}) {
  const { say } = useShared();
  const [addingId, setAddingId] = useState<string | null>(null);
  const [addedIds, setAddedIds] = useState<Set<string>>(() => new Set());
  const searchQuery = [album.title, album.artist].filter(Boolean).join(" ").trim();
  const epubSearch = useLoaded<{ query: string; torrents: TorrentRelease[] }>(
    searchQuery ? `/api/epub/search?q=${encodeURIComponent(searchQuery)}` : null,
    "Couldn't search for EPUBs right now.",
  );

  const addEpub = async (release: TorrentRelease) => {
    if (!release.magnet || addingId) return;
    tap();
    setAddingId(release.id);
    try {
      await request<AddDownloadResult>("/api/torbox/add", "Couldn't add that EPUB.", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "torrents",
          magnet: release.magnet,
          name: release.title,
          onlyIfCached: release.cached,
        }),
      });
      setAddedIds((prev) => new Set(prev).add(release.id));
      say("EPUB added to TorBox — refreshing your library…");
      setTimeout(() => onAdded(), 1800);
    } catch (err) {
      say(err instanceof Error ? err.message : "Couldn't add that EPUB.");
    } finally {
      setAddingId(null);
    }
  };

  return (
    <div className="reader-setup">
      <div className="reader-setup-hero">
        <BookIcon />
        <h2>Read along with {album.title}</h2>
        <p>Attach an EPUB to follow the text as the audiobook plays, or import one from your phone.</p>
        {error && <p className="problem">{error}</p>}
        <button type="button" className="capsule" onClick={onImport}>
          Import .epub from phone
        </button>
      </div>

      <section className="section">
        <div className="section-head">
          <h2>Find EPUB on TorBox</h2>
        </div>
        {epubSearch.loading && <Loading>Searching for EPUBs…</Loading>}
        {epubSearch.error && <p className="problem">{epubSearch.error}</p>}
        {!epubSearch.loading && epubSearch.data && epubSearch.data.torrents.length === 0 && (
          <p className="note">No EPUB releases found automatically. You can import any .epub file from your phone above.</p>
        )}
        {epubSearch.data && epubSearch.data.torrents.length > 0 && (
          <ul className="rows">
            {epubSearch.data.torrents.map((release) => {
              const isAdded = addedIds.has(release.id);
              return (
                <li key={release.id}>
                  <div className="row">
                    <span className="row-text">
                      <strong>{release.title}</strong>
                      <span>
                        {[
                          release.cached ? "Instant" : null,
                          release.format,
                          release.sizeBytes > 0 ? `${(release.sizeBytes / 1_048_576).toFixed(1)} MB` : null,
                          release.seeders > 0 ? `${release.seeders} seeders` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <button
                      type="button"
                      className={`capsule small${isAdded ? " quiet" : ""}`}
                      disabled={isAdded || addingId === release.id}
                      onClick={() => void addEpub(release)}
                    >
                      {isAdded ? "Added" : addingId === release.id ? "Adding…" : "Add EPUB"}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
