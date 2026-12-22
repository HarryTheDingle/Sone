import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { calm, onDrag, project, rubberband, spring } from "./motion";

interface HostProps {
  sheet: ReactNode;
  onClose(): void;
}

/** Holds whatever has slid up from the bottom. It can be dragged away. */
export function SheetHost({ sheet, onClose }: HostProps) {
  // What's being put away stays until it has gone.
  const [shown, setShown] = useState<ReactNode>(null);
  if (sheet && shown !== sheet) setShown(sheet);
  if (!shown) return null;
  return (
    <Panel isOpen={sheet !== null} onClose={onClose} onGone={() => setShown(null)}>
      {shown}
    </Panel>
  );
}

function Panel({ isOpen, onClose, onGone, children }: { isOpen: boolean; onClose(): void; onGone(): void; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLButtonElement>(null);
  const handle = useRef<HTMLDivElement>(null);
  /** How far below its place the sheet is, in pixels. */
  const below = useRef<number | null>(null);
  const flick = useRef(0);
  const stop = useRef(() => {});
  const gone = useRef(onGone);
  gone.current = onGone;

  const place = useCallback((y: number) => {
    below.current = y;
    const height = panel.current!.offsetHeight;
    const share = Math.max(0, Math.min(1, y / height));
    if (calm()) panel.current!.style.opacity = String(1 - share);
    else panel.current!.style.transform = `translateY(${y}px)`;
    scrim.current!.style.opacity = String(1 - share);
  }, []);

  const settle = useCallback(
    (to: "in" | "out", velocity: number) => {
      stop.current();
      const height = panel.current!.offsetHeight + 20;
      if (below.current === null) place(height);
      stop.current = spring({
        from: below.current!,
        to: to === "in" ? 0 : height,
        velocity,
        response: 0.34,
        onMove: place,
        ...(to === "out" && { onRest: () => gone.current() }),
      });
    },
    [place],
  );

  useLayoutEffect(() => {
    settle(isOpen ? "in" : "out", flick.current);
    flick.current = 0;
    if (isOpen) panel.current!.focus({ preventScroll: true });
  }, [isOpen, settle]);

  useEffect(
    () =>
      onDrag(handle.current!, {
        axis: "y",
        direction: 1,
        onStart: () => stop.current(),
        onMove: (y) => place(y < 0 ? rubberband(y, 200) : y),
        onEnd(y, velocity) {
          if (y + project(velocity) > panel.current!.offsetHeight / 2) {
            flick.current = velocity;
            onClose();
          } else settle("in", velocity);
        },
      }),
    [onClose, place, settle],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="sheet-layer">
      <button ref={scrim} type="button" className="scrim" aria-label="Close" onClick={onClose} />
      <div ref={panel} className="sheet" role="dialog" aria-modal="true" tabIndex={-1}>
        <div ref={handle} className="sheet-handle" />
        {children}
      </div>
    </div>
  );
}

/** A sheet someone types in. */
export function FormSheet({ title, action, busy, error, onSubmit, children }: {
  title: string;
  action: string;
  busy?: boolean;
  error?: string | null;
  onSubmit(form: FormData): void;
  children: ReactNode;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit(new FormData(event.currentTarget));
  }
  return (
    <form className="sheet-form" onSubmit={submit}>
      <div className="sheet-top">
        <h2>{title}</h2>
        <button className="capsule small" disabled={busy}>{busy ? "Saving…" : action}</button>
      </div>
      {error && <p className="problem" role="alert">{error}</p>}
      <div className="sheet-scroll" data-scroll>{children}</div>
    </form>
  );
}
