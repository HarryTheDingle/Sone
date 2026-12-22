/** Colours to choose from in Settings. */
export const ACCENTS = {
  orchid: "#cf9bff",
  rose: "#ff93b8",
  ember: "#ff9f73",
  honey: "#f3c75c",
  mint: "#74dfc0",
  sky: "#86c5ff",
} as const;

export type Accent = keyof typeof ACCENTS;

export const isAccent = (name: string | null): name is Accent => name !== null && name in ACCENTS;
