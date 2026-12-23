import { useMemo } from "react";
import type { Album } from "../../shared/types";
import { formatTime } from "../../web/useChapters";
import { useShared } from "../context";
import type { Place } from "../native";
import { TabActions } from "../parts";
import { AlbumTile, heard } from "../songs";
import { Empty, Section, TabHeader } from "../ui";
import { usePullToRefresh } from "../usePullToRefresh";
import { Resume } from "./Home";

/** The audiobooks, and the ones that have been started, latest first. */
export function useBooks() {
  const { albums, placeOf } = useShared();
  return useMemo(() => {
    const books = albums.filter((album) => album.kind === "audiobook");
    const reading = books
      .flatMap((book) => {
        const place = placeOf(book.id);
        return place && place.time > 0 ? [{ book, place }] : [];
      })
      .sort((a, b) => b.place.updatedAt - a.place.updatedAt);
    return { books, reading };
  }, [albums, placeOf]);
}

export function placeLabel(book: Album, place: Place): string {
  const part = book.tracks.findIndex((track) => track.id === place.trackId);
  const time = formatTime(place.time);
  return book.tracks.length > 1 && part >= 0 ? `Part ${part + 1} of ${book.tracks.length}, ${time}` : time;
}

export function Books() {
  const { library } = useShared();
  const ptr = usePullToRefresh(() => library.reload(true));
  const { books, reading } = useBooks();
  return (
    <div className="page" data-scroll {...ptr.bind}>
      {(ptr.pull > 12 || ptr.refreshing) && (
        <div className="ptr" style={{ height: ptr.refreshing ? 36 : Math.min(44, ptr.pull * 0.6) }}>
          {ptr.refreshing ? "Refreshing…" : ptr.ready ? "Release to refresh" : "Pull to refresh"}
        </div>
      )}
      <TabHeader title="Audiobooks">
        <TabActions />
      </TabHeader>
      {library.albums && books.length === 0 && (
        <Empty title="No audiobooks yet">
          <p>Audiobooks saved to TorBox show up here. If one has landed in Music, open it and choose “Move to Audiobooks” from its menu.</p>
        </Empty>
      )}
      {reading.length > 0 && (
        <Section title="Keep listening">
          <ul className="resumes">
            {reading.slice(0, 4).map(({ book, place }) => (
              <li key={book.id}>
                <Resume book={book} detail={placeLabel(book, place)} done={heard(book, place)} />
              </li>
            ))}
          </ul>
        </Section>
      )}
      {books.length > 0 && (
        <Section title="All audiobooks">
          <ul className="grid">
            {books.map((book) => (
              <li key={book.id}>
                <AlbumTile album={book} />
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
