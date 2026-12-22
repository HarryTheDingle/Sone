import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { calm, onDrag, project, spring } from "./motion";
import type { Entry } from "./routes";

interface Props {
  entries: Entry[];
  hidden: boolean;
  onBack(): void;
  children(entry: Entry): ReactNode;
}

/** A trail of screens. New ones slide in from the right, and a swipe from the left edge goes back. */
export function Stack({ entries, hidden, onBack, children }: Props) {
  // A screen being left stays until it has slid away.
  const [shown, setShown] = useState(entries);
  const screens = useRef(new Map<number, HTMLDivElement>());
  /** 0 when the top screen is in place, and 1 when it's off to the right. */
  const away = useRef(0);
  const stop = useRef(() => {});
  /** How fast the finger was going when it let go, in screens a second. */
  const flick = useRef(0);
  const top = entries.at(-1)!;
  const leaving = shown.length > entries.length ? shown[entries.length] : undefined;

  const place = useCallback((value: number, front: number | undefined, behind: number | undefined) => {
    away.current = value;
    const width = innerWidth;
    const over = front === undefined ? undefined : screens.current.get(front);
    const under = behind === undefined ? undefined : screens.current.get(behind);
    if (over) {
      over.style.transform = value ? `translateX(${value * width}px)` : "";
      over.style.opacity = calm() ? String(1 - value) : "";
    }
    if (under) {
      under.style.visibility = value ? "visible" : "";
      under.style.transform = value && !calm() ? `translateX(${(value - 1) * width * 0.28}px)` : "";
      under.style.opacity = value ? String(0.35 + value * 0.65) : "";
    }
  }, []);

  const settle = useCallback(
    (to: 0 | 1, velocity: number, front: number | undefined, behind: number | undefined, onRest?: () => void) => {
      stop.current();
      stop.current = spring({
        from: away.current,
        to,
        velocity,
        response: calm() ? 0.2 : 0.38,
        onMove: (value) => place(Math.min(1, Math.max(0, value)), front, behind),
        onRest,
      });
    },
    [place],
  );

  const before = useRef(entries);
  useLayoutEffect(() => {
    const earlier = before.current;
    before.current = entries;
    if (earlier === entries) return;
    if (entries.length > earlier.length) {
      setShown(entries);
      return;
    }
    // Going back several at once shows only the top one leaving.
    const last = shown.at(-1)!;
    setShown([...entries, ...(entries.some((entry) => entry.key === last.key) ? [] : [last])]);
  }, [entries, shown]);

  const arrived = useRef(new Set(entries.map((entry) => entry.key)));
  useLayoutEffect(() => {
    if (leaving) {
      settle(1, flick.current, leaving.key, top.key, () => {
        place(0, undefined, top.key);
        setShown((now) => now.filter((entry) => entry !== leaving));
      });
      flick.current = 0;
      return;
    }
    const newest = shown.at(-1)!;
    if (arrived.current.has(newest.key)) return;
    arrived.current.add(newest.key);
    const behind = shown.at(-2)?.key;
    place(1, newest.key, behind);
    settle(0, 0, newest.key, behind);
  }, [shown, leaving, top, place, settle]);

  // Swiping back follows the finger.
  const edge = useRef<HTMLDivElement>(null);
  const behind = entries.at(-2)?.key;
  useEffect(() => {
    if (!edge.current || behind === undefined) return;
    return onDrag(edge.current, {
      axis: "x",
      direction: 1,
      onStart: () => stop.current(),
      onMove: (distance) => place(Math.min(1, Math.max(0, distance / innerWidth)), top.key, behind),
      onEnd(distance, velocity) {
        if (distance + project(velocity) > innerWidth / 2) {
          flick.current = velocity / innerWidth;
          onBack();
        } else settle(0, velocity / innerWidth, top.key, behind);
      },
    });
  }, [behind, top.key, onBack, place, settle]);

  return (
    <div className="stack" hidden={hidden}>
      {shown.map((entry, index) => {
        const isTop = entry.key === top.key;
        return (
          <div
            key={entry.key}
            ref={(element) => {
              if (element) screens.current.set(entry.key, element);
              else screens.current.delete(entry.key);
            }}
            className={`screen${isTop || entry === leaving ? "" : " covered"}`}
            inert={!isTop}
            style={{ zIndex: index }}
          >
            {children(entry)}
          </div>
        );
      })}
      {behind !== undefined && <div ref={edge} className="edge" />}
    </div>
  );
}
