import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { useShared } from "./context";
import { hueOf, useCover, type Covered } from "./covers";
import { BackIcon, CheckIcon, ForwardIcon } from "./icons";
import { native } from "./native";

/** An album's cover, or ribbons in a colour of its own when it has none. */
export function Cover({ album, className = "" }: { album: Covered; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const cover = useCover(album, box);
  return (
    <div ref={box} className={`cover ${className}`}>
      {cover === null && <Ribbons hue={hueOf(album)} />}
      {cover && <img src={cover} alt="" draggable={false} />}
    </div>
  );
}

/** Curved stripes of light on a colour, used for covers and the shortcut cards. */
export function Ribbons({ hue, wide }: { hue: number; wide?: boolean }) {
  const id = useId();
  const lean = (hue % 50) - 25;
  return (
    <svg viewBox={wide ? "0 0 120 84" : "0 0 100 100"} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}a`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={`hsl(${hue} 62% 46%)`} />
          <stop offset="1" stopColor={`hsl(${hue + 42} 58% 17%)`} />
        </linearGradient>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={`hsl(${hue - 20} 90% 86%)`} stopOpacity="0" />
          <stop offset="0.55" stopColor={`hsl(${hue - 20} 90% 86%)`} stopOpacity="0.34" />
          <stop offset="1" stopColor={`hsl(${hue} 90% 80%)`} stopOpacity="0.04" />
        </linearGradient>
      </defs>
      <rect width="120" height="100" fill={`url(#${id}a)`} />
      {Array.from({ length: 6 }, (_, i) => {
        const y = 30 + i * 9 + lean * 0.4;
        return (
          <path
            key={i}
            d={`M-10 ${y + 30 - i * 2} C 25 ${y - 22 + i * 3}, 55 ${y + 46 - i * 4}, 130 ${y - 34 + i * 7}`}
            fill="none"
            stroke={`url(#${id}b)`}
            strokeWidth={7 - i * 0.7}
          />
        );
      })}
    </svg>
  );
}

/** Tells the finger it worked. */
export const tap = () => void native.tap();

interface RoundProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  on?: boolean;
}

export function Round({ label, on, className = "", children, ...rest }: RoundProps) {
  return (
    <button type="button" className={`round ${className}`} aria-label={label} aria-pressed={on} {...rest}>
      {children}
    </button>
  );
}

/** The top of a tab, with its name and the buttons that belong to it. */
export function TabHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="tab-header">
      <h1>{title}</h1>
      <div className="tab-header-end">{children}</div>
    </header>
  );
}

/** The top of a screen opened from another. The title appears once the big one has scrolled away. */
export function BackHeader({ title, big, children }: { title: string; big?: boolean; children?: ReactNode }) {
  const { nav } = useShared();
  const mark = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (!mark.current) return;
    const watcher = new IntersectionObserver(([entry]) => setScrolled(!entry!.isIntersecting));
    watcher.observe(mark.current);
    return () => watcher.disconnect();
  }, []);
  return (
    <>
      <header className={`back-header${scrolled ? " scrolled" : ""}`}>
        <Round label="Back" onClick={nav.back}>
          <BackIcon />
        </Round>
        <span className="back-title" aria-hidden="true">{title}</span>
        <div className="back-end">{children}</div>
      </header>
      {big ? <h1 className="page-title">{title}</h1> : null}
      <div ref={mark} className={big ? "mark" : "mark low"} />
    </>
  );
}

/** A named group of things, with a way to see the rest. */
export function Section({ title, onMore, children }: { title: string; onMore?: () => void; children: ReactNode }) {
  return (
    <section className="section">
      {onMore ? (
        <h2>
          <button type="button" onClick={onMore}>
            {title}
            <ForwardIcon />
          </button>
        </h2>
      ) : (
        <h2>{title}</h2>
      )}
      {children}
    </section>
  );
}

/** A choice between a few views of the same thing. */
export function Segments<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: NoInfer<T>;
  onChange(value: NoInfer<T>): void;
}) {
  const at = options.findIndex((option) => option.value === value);
  return (
    <div className="segments" role="group" aria-label={label} style={{ "--count": options.length, "--at": at } as React.CSSProperties}>
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

interface RowProps {
  icon?: ReactNode;
  title: string;
  detail?: ReactNode;
  value?: ReactNode;
  current?: boolean;
  chosen?: boolean;
  danger?: boolean;
  arrow?: boolean;
  disabled?: boolean;
  onClick(): void;
}

/** One line in a list or menu that does something when pressed. */
export function Row({ icon, title, detail, value, current, chosen, danger, arrow, disabled, onClick }: RowProps) {
  return (
    <button type="button" className={`line${danger ? " danger" : ""}`} aria-current={current || undefined} aria-pressed={chosen} disabled={disabled} onClick={onClick}>
      {icon && <span className="line-icon">{icon}</span>}
      <span className="line-text">
        <strong>{title}</strong>
        {detail && <span>{detail}</span>}
      </span>
      {value !== undefined && <span className="line-value">{value}</span>}
      {chosen && <CheckIcon />}
      {arrow && <ForwardIcon />}
    </button>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {children}
    </div>
  );
}

export function Loading({ children = "Loading…" }: { children?: ReactNode }) {
  return <p className="loading" role="status">{children}</p>;
}

/** A ring that fills as something is saved. */
export function Ring({ progress }: { progress: number }) {
  const around = 2 * Math.PI * 9;
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" strokeWidth="2.4" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" opacity="0.25" />
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="var(--accent)"
        strokeLinecap="round"
        strokeDasharray={around}
        strokeDashoffset={around * (1 - Math.max(0.04, progress))}
        transform="rotate(-90 12 12)"
      />
    </svg>
  );
}

export const count = (n: number, one: string, many = `${one}s`) => (n === 1 ? `1 ${one}` : `${n.toLocaleString("en-GB")} ${many}`);
