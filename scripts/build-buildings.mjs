// Building art: assets-source/buildings/art/<id>_<level>.png (plus lot.png and construction.png), drawn at
// the islands' pixel density. Each image is scaled 2x (nearest) and padded so its bottom centre is the
// front corner of its ground slab (the middle of its lowest row), which the game puts on the front corner of
// the 2x2 lot. Writes public/generated/buildings/ and src/data/generated/building-art.json.
// assets-source/buildings/art-noground/ holds the same images with the ground slab taken out (same canvas):
// where one exists, its pixels are drawn, still placed by the original's slab corner.
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import { ROOT, SOURCE, GEN_DATA, GEN_PUBLIC, fail, readPng, writePng, writeJson } from "./lib/common.mjs";
import { castShadow } from "./lib/shadow.mjs";

const SCALE = 2;
const dir = path.join(SOURCE, "buildings", "art");
const bareDir = path.join(SOURCE, "buildings", "art-noground");
const buildings = JSON.parse(fs.readFileSync(path.join(ROOT, "src", "data", "buildings.json"), "utf8")).buildings;
const outDir = path.join(GEN_PUBLIC, "buildings");
fs.rmSync(outDir, { recursive: true, force: true });
const done = [];
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".png")).sort()) {
  const name = file.slice(0, -4);
  if (name !== "lot" && name !== "construction") {
    const m = /^(.+)_(\d+)$/.exec(name);
    if (!m || !buildings[m[1]]) fail(`assets-source/buildings/art/${file} doesn't name a building in buildings.json`);
    const lvl = Number(m[2]);
    if (!(lvl >= 1 && lvl < buildings[m[1]].levels.length)) fail(`${m[1]} has no level ${lvl}`);
  }
  const img = readPng(path.join(dir, file));
  const barePath = path.join(bareDir, file);
  const bare = fs.existsSync(barePath) ? readPng(barePath) : img;
  if (bare.width !== img.width || bare.height !== img.height) fail(`art-noground/${file} isn't the same size as art/${file}`);
  const alpha = (x, y) => img.data[(y * img.width + x) * 4 + 3];
  let minX = img.width, maxX = -1, minY = img.height, maxY = -1;
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++)
      if (alpha(x, y) > 0) (minX = Math.min(minX, x), maxX = Math.max(maxX, x), minY = Math.min(minY, y), maxY = Math.max(maxY, y));
  if (maxX < 0) fail(`${file} is empty`);
  let bl = img.width, br = -1;
  for (let x = 0; x < img.width; x++) if (alpha(x, maxY) > 0) (bl = Math.min(bl, x), br = Math.max(br, x));
  const anchor = (bl + br + 1) / 2; // in source pixels, between columns
  const half = Math.ceil(Math.max(anchor - minX, maxX + 1 - anchor));
  const w = half * 2 * SCALE, h = (maxY - minY + 1) * SCALE;
  const out = new PNG({ width: w, height: h });
  const left = Math.round((half - anchor) * SCALE);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const sx = Math.floor((x - left) / SCALE), sy = minY + Math.floor(y / SCALE);
      if (sx < minX || sx > maxX) continue;
      bare.data.copy(out.data, (y * w + x) * 4, (sy * img.width + sx) * 4, (sy * img.width + sx) * 4 + 4);
    }
  writePng(path.join(outDir, file), out);
  writePng(path.join(outDir, `${name}_shadow.png`), castShadow(bare, minX, maxX, minY, maxY, anchor, half, SCALE));
  done.push(name);
}
for (const [id, b] of Object.entries(buildings))
  for (let l = 1; l < b.levels.length; l++) if (!done.includes(`${id}_${l}`)) console.warn(`[build] buildings: ${id} level ${l} has no art, using the placeholder`);
writeJson(path.join(GEN_DATA, "building-art.json"), done);
console.log(`[build] buildings: ${done.length} images`);
