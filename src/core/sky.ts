// Time of day (visual only): the sky's colours, the world's light and the stars for a clock hour.
import skyJson from "../data/sky.json";

export interface SkyLook {
  top: string;
  middle: string;
  bottom: string;
  /** Red, green and blue multipliers for the world: [1, 1, 1] is full daylight. */
  light: [number, number, number];
  /** 0 (no stars) to 1. */
  stars: number;
}

interface SkyKey extends SkyLook {
  hour: number;
}

export const SKY = skyJson as unknown as { updateSeconds: number; starCount: number; keys: SkyKey[] };

/** The local hour of a moment, with minutes as a fraction (13:30 -> 13.5). */
export function hourOf(date: Date): number {
  return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
}

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const toHex = (rgb: number[]) => "#" + rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const mixColor = (a: string, b: string, t: number) => toHex(hex(a).map((v, i) => v + (hex(b)[i] - v) * t));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** How the sky looks at `hour` (0-24), blending smoothly between the keys in sky.json. */
export function skyAt(hour: number, keys: SkyKey[] = SKY.keys): SkyLook {
  const h = ((hour % 24) + 24) % 24;
  let i = keys.findIndex((k) => k.hour > h);
  if (i <= 0) i = keys.length - 1;
  const a = keys[i - 1], b = keys[i];
  const raw = b.hour === a.hour ? 0 : (h - a.hour) / (b.hour - a.hour);
  const t = raw * raw * (3 - 2 * raw); // ease in and out
  return {
    top: mixColor(a.top, b.top, t),
    middle: mixColor(a.middle, b.middle, t),
    bottom: mixColor(a.bottom, b.bottom, t),
    light: [0, 1, 2].map((c) => mix(a.light[c], b.light[c], t)) as [number, number, number],
    stars: mix(a.stars, b.stars, t),
  };
}
