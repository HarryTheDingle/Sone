import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { GripIcon } from "./icons";
import { tap } from "./ui";

interface Props<T> {
  items: T[];
  keyOf(item: T): string | number;
  nameOf(item: T): string;
  onMove(from: number, to: number): void;
  children(item: T, index: number): ReactNode;
}

const ROW = 60;
const EDGE = 70;

/** A list whose rows can be dragged into a new order by their handles. */
export function Reorder<T>({ items, keyOf, nameOf, onMove, children }: Props<T>) {
  const list = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<{ from: number; to: number; offset: number } | null>(null);

  function grab(event: PointerEvent<HTMLButtonElement>, from: number) {
    const handle = event.currentTarget;
    const scroller = list.current!.closest<HTMLElement>("[data-scroll]")!;
    const started = { y: event.clientY, scroll: scroller.scrollTop };
    let y = event.clientY;
    let to = from;
    let frame = 0;
    handle.setPointerCapture(event.pointerId);
    tap();

    const update = () => {
      const offset = y - started.y + scroller.scrollTop - started.scroll;
      const next = Math.max(0, Math.min(items.length - 1, from + Math.round(offset / ROW)));
      if (next !== to) tap();
      to = next;
      setDrag({ from, to, offset });
    };
    // Holding a row near the end of the screen scrolls the list.
    const follow = () => {
      const box = scroller.getBoundingClientRect();
      const over = y < box.top + EDGE ? y - box.top - EDGE : y > box.bottom - EDGE ? y - box.bottom + EDGE : 0;
      if (over) {
        scroller.scrollTop += over / 7;
        update();
      }
      frame = requestAnimationFrame(follow);
    };
    const move = (moved: globalThis.PointerEvent) => {
      y = moved.clientY;
      update();
    };
    const end = () => {
      cancelAnimationFrame(frame);
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      setDrag(null);
      if (to !== from) onMove(from, to);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    update();
    frame = requestAnimationFrame(follow);
  }

  function press(event: KeyboardEvent, from: number) {
    const to = event.key === "ArrowUp" ? from - 1 : event.key === "ArrowDown" ? from + 1 : -1;
    if (to < 0 || to >= items.length) return;
    event.preventDefault();
    onMove(from, to);
  }

  const shift = (index: number) => {
    if (!drag) return undefined;
    if (index === drag.from) return `translateY(${drag.offset}px)`;
    if (index > drag.from && index <= drag.to) return `translateY(${-ROW}px)`;
    if (index < drag.from && index >= drag.to) return `translateY(${ROW}px)`;
    return undefined;
  };

  return (
    <ul ref={list} className={`reorder${drag ? " dragging" : ""}`}>
      {items.map((item, index) => (
        <li key={keyOf(item)} className={drag?.from === index ? "lifted" : undefined} style={{ height: ROW, transform: shift(index) }}>
          {children(item, index)}
          <button
            type="button"
            className="grip"
            aria-label={`Move ${nameOf(item)}. Use the up and down arrow keys.`}
            onPointerDown={(event) => grab(event, index)}
            onKeyDown={(event) => press(event, index)}
          >
            <GripIcon />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function moved<T>(items: T[], from: number, to: number): T[] {
  const item = items[from];
  return item === undefined ? items : items.toSpliced(from, 1).toSpliced(to, 0, item);
}
