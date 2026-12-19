// Copies the floating-island art (assets-source/islands/) into public/generated/islands/ and writes
// src/data/generated/islands.json with each island's place, tiles, neighbours ("bridges") and animated waterfalls. The geometry comes from
// assets-source/islands/geometry.json, made by scripts/islands/layout.py; names, costs and unlock
// times are in src/data/islands.json.
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import { ROOT, SOURCE, GEN_DATA, GEN_PUBLIC, fail, readPng, writePng, writeJson } from "./lib/common.mjs";

const dir = path.join(SOURCE, "islands");
const geo = JSON.parse(fs.readFileSync(path.join(dir, "geometry.json"), "utf8"));
const defs = JSON.parse(fs.readFileSync(path.join(ROOT, "src", "data", "islands.json"), "utf8")).islands;
for (const id of Object.keys(defs)) if (!geo.islands[id]) fail(`islands.json names "${id}", which has no layout. Add it to assets-source/islands/layout.json and run scripts/islands/layout.py`);
for (const id of Object.keys(geo.islands)) if (!defs[id]) fail(`Island "${id}" is laid out but missing from src/data/islands.json`);

const out = path.join(GEN_PUBLIC, "islands");
fs.rmSync(out, { recursive: true, force: true });
const copy = (from, to) => {
  if (!fs.existsSync(from)) fail(`${path.relative(ROOT, from)} is missing`);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
};
const arts = new Set(Object.values(geo.islands).map((i) => i.art));
for (const a of [...arts, "cloud"]) copy(path.join(dir, "art", `${a}.png`), path.join(out, `${a}.png`));
for (const id of Object.keys(geo.islands)) copy(path.join(dir, "grids", `${id}.png`), path.join(out, `grid_${id}.png`));

// Waterfalls: for each art with one, a strip of frames the size of its box. Each frame holds only the
// water pixels, with bands of light sliding down them (each column offset a little so it doesn't look
// striped). The bands repeat every frames x step pixels, so the last frame flows into the first.
const fallsCfg = JSON.parse(fs.readFileSync(path.join(dir, "waterfalls.json"), "utf8"));
const falls = {};
for (const [art, f] of Object.entries(fallsCfg.falls)) {
  if (!arts.has(art)) fail(`waterfalls.json names art "${art}", which no island uses`);
  const src = readPng(path.join(dir, "art", `${art}.png`));
  const [x0, y0, x1, y1] = f.box;
  const w = x1 - x0, h = y1 - y0, n = fallsCfg.frames, step = 2, period = n * step;
  const sheet = new PNG({ width: w * n, height: h });
  for (let x = 0; x < w; x++) {
    // Neighbouring columns stay nearly in step, so the light forms wavy bands rather than speckles.
    const colOffset = ((Math.round(3 * Math.sin(x * 0.7) + 2 * Math.sin(x * 1.9)) % period) + period) % period;
    for (let y = 0; y < h; y++) {
      const i = ((y0 + y) * src.width + (x0 + x)) * 4;
      const [r, g, b, a] = src.data.subarray(i, i + 4);
      const lum = (r * 3 + g * 6 + b) / 10;
      if (!(a > 0 && b >= g - 10 && b > r + f.minBlueOverRed && lum > 110)) continue;
      for (let k = 0; k < n; k++) {
        const phase = (((y - k * step + colOffset) % period) + period) % period;
        // A bright head, a softer tail, then the water as painted.
        const lift = phase < 2 ? 0.38 : phase < 5 ? 0.16 : phase >= period - 3 ? -0.07 : 0;
        const mix = (c) => Math.max(0, Math.min(255, Math.round(lift >= 0 ? c + (255 - c) * lift : c * (1 + lift))));
        const o = (y * w * n + k * w + x) * 4;
        sheet.data[o] = mix(r);
        sheet.data[o + 1] = mix(g);
        sheet.data[o + 2] = mix(b);
        sheet.data[o + 3] = a;
      }
    }
  }
  writePng(path.join(out, `falls_${art}.png`), sheet);
  falls[art] = { x: x0, y: y0, w, h, frames: n, frameMs: fallsCfg.frameMs, artWidth: src.width };
}

writeJson(path.join(GEN_DATA, "islands.json"), { islands: geo.islands, bridges: geo.bridges, arts: [...arts], falls });
console.log(`[build] islands: ${Object.keys(geo.islands).length} islands, ${Object.keys(falls).length} waterfalls`);
