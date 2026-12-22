export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

interface SpringOptions {
  from: number;
  to: number;
  /** In units a second. */
  velocity?: number;
  /** 1 settles without overshooting. Lower bounces. */
  damping?: number;
  /** Roughly how many seconds it takes to get there. */
  response?: number;
  onMove(value: number): void;
  onRest?(): void;
}

/** Moves a value like a weight on a spring. Returns a way to stop it, leaving the value where it is. */
export function spring({ from, to, velocity = 0, damping = 1, response = 0.36, onMove, onRest }: SpringOptions): () => void {
  const frequency = (2 * Math.PI) / response;
  const start = from - to;
  const near = Math.max(0.0005, Math.abs(start) * 0.0015);
  let began: number | null = null;
  let frame = 0;

  const offset = (t: number) => {
    if (damping >= 1) return (start + (velocity + frequency * start) * t) * Math.exp(-frequency * t);
    const ringing = frequency * Math.sqrt(1 - damping * damping);
    const push = (velocity + damping * frequency * start) / ringing;
    return Math.exp(-damping * frequency * t) * (start * Math.cos(ringing * t) + push * Math.sin(ringing * t));
  };

  const step = (now: number) => {
    began ??= now;
    const t = (now - began) / 1000;
    const value = offset(t);
    if (t > 0.1 && Math.abs(value) < near && Math.abs(offset(t + 0.03)) < near) {
      onMove(to);
      onRest?.();
      return;
    }
    onMove(to + value);
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
}

/** Where a flick would come to rest, using the same slowing-down as iOS scrolling. */
export const project = (velocity: number, rate = 0.99) => ((velocity / 1000) * rate) / (1 - rate);

/** Resists more the further something is pulled past its edge. */
export const rubberband = (over: number, size: number) => (over * size * 0.55) / (size + 0.55 * Math.abs(over));

/** Follows a finger, and works out how fast it was going when it let go. */
export class Tracker {
  private points: { at: number; value: number }[] = [];

  add(value: number) {
    const at = performance.now();
    this.points.push({ at, value });
    this.points = this.points.filter((point) => at - point.at < 100);
  }

  /** In pixels a second. */
  velocity(): number {
    const first = this.points[0];
    const last = this.points.at(-1);
    if (!first || !last || performance.now() - last.at > 80 || last.at === first.at) return 0;
    return ((last.value - first.value) / (last.at - first.at)) * 1000;
  }
}

interface DragOptions {
  axis: "x" | "y";
  /** Only movement this way starts the drag: 1 is right or down, -1 is left or up. */
  direction: 1 | -1;
  /** Return false to leave the touch alone. */
  canStart?(event: PointerEvent): boolean;
  onStart?(): void;
  onMove(distance: number): void;
  onEnd(distance: number, velocity: number): void;
}

const SLOP = 8;

/** Watches an element for a drag along one axis, leaving taps and scrolling the other way alone. */
export function onDrag(element: HTMLElement, options: DragOptions): () => void {
  let start: { x: number; y: number; id: number } | null = null;
  let dragging = false;
  let tracker = new Tracker();
  const along = (event: PointerEvent) => (options.axis === "x" ? event.clientX - start!.x : event.clientY - start!.y);
  const across = (event: PointerEvent) => (options.axis === "x" ? event.clientY - start!.y : event.clientX - start!.x);

  const down = (event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0 || options.canStart?.(event) === false) return;
    start = { x: event.clientX, y: event.clientY, id: event.pointerId };
    dragging = false;
    tracker = new Tracker();
  };

  const move = (event: PointerEvent) => {
    if (!start || event.pointerId !== start.id) return;
    const distance = along(event);
    if (!dragging) {
      if (Math.abs(across(event)) > SLOP && Math.abs(across(event)) > Math.abs(distance)) return void (start = null);
      if (distance * options.direction < SLOP) {
        if (distance * options.direction < -SLOP) start = null;
        return;
      }
      dragging = true;
      element.setPointerCapture(event.pointerId);
      options.onStart?.();
    }
    tracker.add(distance);
    options.onMove(distance - SLOP * options.direction);
  };

  const up = (event: PointerEvent) => {
    if (!start || event.pointerId !== start.id) return;
    const distance = along(event) - SLOP * options.direction;
    start = null;
    if (!dragging) return;
    dragging = false;
    // The finger lifting off a button at the end of a drag isn't a press.
    addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => removeEventListener("click", swallow, { capture: true }), 50);
    options.onEnd(distance, event.type === "pointercancel" ? 0 : tracker.velocity());
  };

  element.addEventListener("pointerdown", down);
  element.addEventListener("pointermove", move);
  element.addEventListener("pointerup", up);
  element.addEventListener("pointercancel", up);
  return () => {
    element.removeEventListener("pointerdown", down);
    element.removeEventListener("pointermove", move);
    element.removeEventListener("pointerup", up);
    element.removeEventListener("pointercancel", up);
  };
}

function swallow(event: Event) {
  event.stopPropagation();
  event.preventDefault();
}
