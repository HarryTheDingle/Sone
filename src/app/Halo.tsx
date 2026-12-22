import { useEffect, useState } from "react";

const STRANDS = 54;
const SCALE = 1.5;

interface Ribbon {
  /** Where it crosses the left and right edges, as a share of the height. */
  from: number;
  to: number;
  width: number;
  bend: number;
  phase: number;
  twist: number;
  shift: number;
  light: number;
}

const RIBBONS: Ribbon[] = [
  { from: 0.02, to: 0.3, width: 0.24, bend: 0.1, phase: 0.4, twist: 1.5, shift: 0, light: 1 },
  { from: 0.78, to: 0.36, width: 0.3, bend: 0.13, phase: 2.1, twist: 1.1, shift: 38, light: 0.7 },
];

/** Ribbons of light behind a screen, in the given colour. They drift slowly, unless motion is turned off. */
export function Halo({ color }: { color: string }) {
  const [layers, setLayers] = useState<{ color: string; pictures: string[] }[]>(() => {
    const ready = drawn.get(color);
    return ready ? [{ color, pictures: ready }] : [];
  });

  // A new colour fades in over the old one.
  useEffect(() => {
    let stale = false;
    void draw(color).then((pictures) => {
      if (!stale) setLayers((now) => (now.at(-1)?.color === color ? now : [...now.slice(-1), { color, pictures }]));
    });
    return () => {
      stale = true;
    };
  }, [color]);

  return (
    <div className="halo" aria-hidden="true">
      {layers.map((layer) => (
        <div key={layer.color} className="halo-layer">
          {layer.pictures.map((picture) => (
            <div key={picture} className="strands" style={{ backgroundImage: `url(${picture})` }} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Each colour is drawn once and shared by every screen, which only has to move the picture. */
const drawn = new Map<string, string[]>();
const MAX_DRAWN = 16;

async function draw(color: string): Promise<string[]> {
  const ready = drawn.get(color);
  if (ready) return ready;
  const pictures = await Promise.all(RIBBONS.map((ribbon) => paint(ribbon, color)));
  drawn.set(color, pictures);
  const [oldest] = drawn.keys();
  if (drawn.size > MAX_DRAWN) drawn.delete(oldest!);
  return pictures;
}

function paint(ribbon: Ribbon, color: string): Promise<string> {
  const canvas = document.createElement("canvas");
  const width = Math.max(innerWidth, 390);
  const height = Math.max(innerHeight, 700);
  canvas.width = width * SCALE;
  canvas.height = height * SCALE;
  const context = canvas.getContext("2d")!;
  context.scale(SCALE, SCALE);
  context.globalCompositeOperation = "lighter";

  const [hue, saturation, lightness] = toHsl(color);
  const ink = (alpha: number, turn: number, lift: number) =>
    `hsl(${hue + ribbon.shift + turn} ${saturation}% ${Math.min(88, lightness + lift)}% / ${alpha})`;

  for (let i = 0; i < STRANDS; i += 1) {
    const across = i / (STRANDS - 1) - 0.5;
    // Strands near one side catch the light, which is what makes it look like silk.
    const shine = Math.exp(-(((across - 0.18) / 0.2) ** 2));
    const alpha = (0.07 + shine * 0.26) * ribbon.light;
    const fade = context.createLinearGradient(0, 0, width, 0);
    fade.addColorStop(0, ink(0, -24, 0));
    fade.addColorStop(0.22, ink(alpha * 0.8, -18, 0));
    fade.addColorStop(0.6, ink(alpha, 0, shine * 18));
    fade.addColorStop(1, ink(0, 22, 0));
    context.strokeStyle = fade;
    context.lineWidth = 1.1 + shine * 0.7;
    context.beginPath();
    for (let step = 0; step <= 48; step += 1) {
      const x = step / 48;
      const middle = ribbon.from + (ribbon.to - ribbon.from) * x + Math.sin(x * Math.PI * 1.35 + ribbon.phase) * ribbon.bend;
      const spread = Math.cos(x * Math.PI * ribbon.twist + ribbon.phase * 0.6 + across * 0.9);
      const y = (middle + across * ribbon.width * spread) * height;
      if (step === 0) context.moveTo(0, y);
      else context.lineTo(x * width, y);
    }
    context.stroke();
  }
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob ? URL.createObjectURL(blob) : "")));
}

/** Reads any colour CSS understands. */
export function toHsl(color: string): [number, number, number] {
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].map((value) => value / 255) as [number, number, number];
  const high = Math.max(r, g, b);
  const low = Math.min(r, g, b);
  const spread = high - low;
  const lightness = (high + low) / 2;
  if (spread === 0) return [0, 0, lightness * 100];
  const hue = high === r ? ((g - b) / spread + 6) % 6 : high === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
  return [hue * 60, (spread / (1 - Math.abs(2 * lightness - 1))) * 100, lightness * 100];
}

/** Makes a cover's colour bright enough to use for buttons and light on a dark screen. */
export function brighten(color: string): string {
  if (!color) return "";
  const [hue, saturation] = toHsl(color);
  return `hsl(${Math.round(hue)} ${Math.round(Math.min(90, Math.max(55, saturation)))}% 74%)`;
}
