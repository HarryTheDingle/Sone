const STRANDS = 14;
const RADIUS = 10.4;
const START = -0.16 * Math.PI;
const SWEEP = 1.34 * Math.PI;

/** Sone's mark, the same as its icon: an S made of strands of light. */
export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 64 64" fill="none" strokeLinejoin="round" aria-hidden="true">
      <defs>
        <linearGradient id="sone" x1="44" y1="11" x2="20" y2="53" gradientUnits="userSpaceOnUse">
          <stop stopColor="#9db4ff" />
          <stop offset="0.45" stopColor="#c98cff" />
          <stop offset="1" stopColor="#ff86c3" />
        </linearGradient>
      </defs>
      {PATHS.map(({ path, light }) => (
        <path key={path} d={path} stroke="url(#sone)" strokeWidth={0.7 + light * 1.1} opacity={0.22 + light * 0.75} />
      ))}
    </svg>
  );
}

/** Two arcs, one turning each way. */
function middle(t: number): [number, number] {
  const isTop = t <= 0.5;
  const angle = isTop ? START - t * 2 * SWEEP : -0.5 * Math.PI + (t - 0.5) * 2 * SWEEP;
  return [32 + RADIUS * 1.24 * Math.cos(angle), 32 + (isTop ? -RADIUS : RADIUS) + RADIUS * Math.sin(angle)];
}

const PATHS = Array.from({ length: STRANDS }, (_, strand) => {
  const across = strand / (STRANDS - 1) - 0.5;
  const points = Array.from({ length: 61 }, (_, step) => {
    const t = step / 60;
    const [x, y] = middle(t);
    const [ahead, below] = middle(Math.min(1, t + 0.003));
    const [behind, above] = middle(Math.max(0, t - 0.003));
    const length = Math.hypot(ahead - behind, below - above) || 1;
    const width = (0.9 + 9.4 * Math.sin(Math.PI * t) ** 0.75) * (0.62 + 0.38 * Math.cos((t - 0.5) * 3.2 + across * 0.9));
    const shift = (across * width) / length;
    return `${(x - (below - above) * shift).toFixed(2)} ${(y + (ahead - behind) * shift).toFixed(2)}`;
  });
  return { path: `M${points.join("L")}`, light: Math.exp(-(((across + 0.14) / 0.17) ** 2)) };
});
