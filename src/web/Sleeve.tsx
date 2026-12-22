import { useState } from "react";
import type { Album } from "../shared/types";

const INKS = [
  ["#f7b538", "#7a2e1d"],
  ["#e4572e", "#ffe3b8"],
  ["#76b5a0", "#143642"],
  ["#c5d86d", "#2b4141"],
  ["#e8a0bf", "#4a1942"],
  ["#8ab6e8", "#1d2f6f"],
] as const;

/** The album's own cover, or a printed sleeve drawn from its name when it has none. */
export function Sleeve({ album }: { album: Pick<Album, "title" | "artist" | "artUrls"> }) {
  const [failed, setFailed] = useState<string[]>([]);
  const art = album.artUrls.find((url) => !failed.includes(url));
  if (art) {
    return <img className="sleeve" src={art} alt="" loading="lazy" onError={() => setFailed((urls) => [...urls, art])} />;
  }

  const seed = hash(`${album.artist}${album.title}`);
  const [paper, ink] = INKS[seed % INKS.length]!;
  const x = 20 + ((seed >>> 4) % 60);
  const y = 25 + ((seed >>> 10) % 45);
  const gap = 5 + ((seed >>> 16) % 4);
  return (
    <svg className="sleeve" viewBox="0 0 100 100" aria-hidden="true">
      <rect width="100" height="100" fill={paper} />
      {(seed >>> 20) % 2 === 0
        ? Array.from({ length: 7 }, (_, i) => (
            <circle key={i} cx={x} cy={y} r={(i + 1) * gap} fill="none" stroke={ink} strokeWidth="2.4" />
          ))
        : Array.from({ length: 6 }, (_, i) => (
            <rect key={i} x={i * 17} y={y - (((seed >>> i) % 5) * gap) / 2} width="11" height="100" fill={ink} />
          ))}
    </svg>
  );
}

function hash(text: string): number {
  let value = 2166136261;
  for (const char of text) value = Math.imul(value ^ char.codePointAt(0)!, 16777619);
  return value >>> 0;
}
