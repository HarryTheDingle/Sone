import { FavouriteButton, OrderButtons, SongButton } from "./Songs";
import type { Player } from "./usePlayer";

export function QueuePage({ player }: { player: Player }) {
  const { album, track, upcoming } = player;
  if (!album || !track) {
    return (
      <>
        <h1>Queue</h1>
        <p className="notice">Play an album or a playlist and its songs will line up here.</p>
      </>
    );
  }
  return (
    <div className="results">
      <h1>Queue</h1>
      <h2>Playing now</h2>
      <div className="row">
        <SongButton song={{ album, track }} current onPlay={player.toggle} />
        <FavouriteButton song={{ album, track }} />
      </div>
      <h2>Next</h2>
      {upcoming.length === 0 && <p className="notice">Nothing after this. Add songs from the three-dot menu beside them.</p>}
      <ul className="songs">
        {upcoming.map((song, index) => (
          <li key={song.key} className="row">
            <SongButton song={song} onPlay={() => player.jump(song.key)} />
            <OrderButtons
              title={song.track.title}
              first={index === 0}
              last={index === upcoming.length - 1}
              onMove={(by) => player.moveUpcoming(song.key, by)}
              onRemove={() => player.removeUpcoming(song.key)}
            />
          </li>
        ))}
      </ul>
      {upcoming.length > 1 && <button className="text" onClick={player.clearUpcoming}>Clear what's next</button>}
    </div>
  );
}
