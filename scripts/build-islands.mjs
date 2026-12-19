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

// Flowing water and lava (assets-source/islands/flows.json): for each art, a strip of frames covering
// the flowing pixels. Each frame holds only those pixels, with bands of light sliding down them
// (neighbouring columns nearly in step, so they form wavy bands). The bands repeat every
// frames x 2 pixels, so the last frame flows into the first.
const flowsCfg = JSON.parse(fs.readFileSync(path.join(dir, "flows.json"), "utf8"));
const isFlow = {
  water: (r, g, b, a, f) => a > 0 && b >= g - 10 && b > r + f.minBlueOverRed && (r * 3 + g * 6 + b) / 10 > 110,
  lava: (r, g, b, a) => a > 0 && r > 170 && r - b > 110 && g < 215 && g > 35,
};
// What the light blends toward: white foam on water, yellow-hot on lava.
const glow = { water: [255, 255, 255], lava: [255, 236, 140] };
const falls = {};
for (const [art, f] of Object.entries(flowsCfg.flows)) {
  if (!arts.has(art)) fail(`flows.json names art "${art}", which no island uses`);
  if (!isFlow[f.kind]) fail(`flows.json: "${art}" has unknown kind "${f.kind}" (water or lava)`);
  const src = readPng(path.join(dir, "art", `${art}.png`));
  const px = (x, y) => src.data.subarray((y * src.width + x) * 4, (y * src.width + x) * 4 + 4);
  // Shrink the box to the flowing pixels it holds.
  let [x0, y0, x1, y1] = [Infinity, Infinity, -1, -1];
  for (let y = f.box[1]; y < Math.min(f.box[3], src.height); y++)
    for (let x = f.box[0]; x < Math.min(f.box[2], src.width); x++)
      if (isFlow[f.kind](...px(x, y), f)) (x0 = Math.min(x0, x)), (y0 = Math.min(y0, y)), (x1 = Math.max(x1, x + 1)), (y1 = Math.max(y1, y + 1));
  if (x1 < 0) fail(`flows.json: no ${f.kind} pixels in the box for "${art}"`);
  const w = x1 - x0, h = y1 - y0, n = f.frames, step = 2, period = n * step;
  const [gr, gg, gb] = glow[f.kind];
  const sheet = new PNG({ width: w * n, height: h });
  for (let x = 0; x < w; x++) {
    const colOffset = ((Math.round(3 * Math.sin(x * 0.7) + 2 * Math.sin(x * 1.9)) % period) + period) % period;
    for (let y = 0; y < h; y++) {
      const [r, g, b, a] = px(x0 + x, y0 + y);
      if (!isFlow[f.kind](r, g, b, a, f)) continue;
      for (let k = 0; k < n; k++) {
        const phase = (((y - k * step + colOffset) % period) + period) % period;
        // A bright head, a softer tail, a slightly dark trough, then the art as painted.
        const lift = phase < 2 ? 0.38 : phase < 5 ? 0.16 : phase >= period - 3 ? -0.07 : 0;
        const mix = (c, to) => Math.max(0, Math.min(255, Math.round(lift >= 0 ? c + (to - c) * lift : c * (1 + lift))));
        const o = (y * w * n + k * w + x) * 4;
        sheet.data[o] = mix(r, gr);
        sheet.data[o + 1] = mix(g, gg);
        sheet.data[o + 2] = mix(b, gb);
        sheet.data[o + 3] = a;
      }
    }
  }
  writePng(path.join(out, `falls_${art}.png`), sheet);
  falls[art] = { x: x0, y: y0, w, h, frames: n, frameMs: f.frameMs, artWidth: src.width };
}

writeJson(path.join(GEN_DATA, "islands.json"), { islands: geo.islands, bridges: geo.bridges, arts: [...arts], falls });
console.log(`[build] islands: ${Object.keys(geo.islands).length} islands, ${Object.keys(falls).length} flowing water and lava`);
