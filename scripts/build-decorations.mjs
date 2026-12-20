// Decoration art: assets-source/decorations/<id>.png, drawn at the islands' pixel density (1 art pixel =
// 2 world pixels). Each image is scaled 2x (nearest) and padded so its bottom centre is where it stands:
//  - "stand" pieces (trees, posts) put the middle of their lowest two rows on the middle of their tile;
//  - everything else (ponds, paths, statues on a plinth) puts its lowest pixel on the tile's front corner.
// The game puts the image's bottom centre on the tile's front corner. Writes public/generated/decorations/
// and src/data/generated/decoration-art.json.
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import { ROOT, SOURCE, GEN_DATA, GEN_PUBLIC, fail, readPng, writePng, writeJson } from "./lib/common.mjs";
import { castShadow } from "./lib/shadow.mjs";

const SCALE = 2;
const TILE_HALF_H = 16; // world pixels from a tile's middle down to its front corner
const dir = path.join(SOURCE, "decorations");
const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
const decorations = JSON.parse(fs.readFileSync(path.join(ROOT, "src", "data", "buildings.json"), "utf8")).decorations;
const stand = new Set(manifest.stand);
const flat = new Set(manifest.flat ?? []);
const outDir = path.join(GEN_PUBLIC, "decorations");
fs.rmSync(outDir, { recursive: true, force: true });
const done = [];
const shadows = [];
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".png")).sort()) {
  const id = file.slice(0, -4);
  if (!decorations[id]) fail(`assets-source/decorations/${file} doesn't name a decoration in buildings.json`);
  const img = readPng(path.join(dir, file));
  const alpha = (x, y) => img.data[(y * img.width + x) * 4 + 3];
  let minX = img.width, maxX = -1, minY = img.height, maxY = -1;
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++)
      if (alpha(x, y) > 0) (minX = Math.min(minX, x), maxX = Math.max(maxX, x), minY = Math.min(minY, y), maxY = Math.max(maxY, y));
  if (maxX < 0) fail(`${file} is empty`);
  let sum = 0, count = 0;
  for (let y = Math.max(minY, maxY - (stand.has(id) ? 1 : 0)); y <= maxY; y++)
    for (let x = minX; x <= maxX; x++) if (alpha(x, y) > 0) (sum += x + 0.5, count++);
  const anchor = Math.round((sum / count) * 2) / 2; // source pixels, snapped to half pixels
  const half = Math.ceil(Math.max(anchor - minX, maxX + 1 - anchor));
  const pad = stand.has(id) ? TILE_HALF_H : 0;
  const w = half * 2 * SCALE, h = (maxY - minY + 1) * SCALE + pad;
  const out = new PNG({ width: w, height: h });
  const left = Math.round((half - anchor) * SCALE);
  for (let y = 0; y < h - pad; y++)
    for (let x = 0; x < w; x++) {
      const sx = Math.floor((x - left) / SCALE), sy = minY + Math.floor(y / SCALE);
      if (sx < minX || sx > maxX) continue;
      img.data.copy(out.data, (y * w + x) * 4, (sy * img.width + sx) * 4, (sy * img.width + sx) * 4 + 4);
    }
  writePng(path.join(outDir, file), out);
  // Everything casts a shadow except the pieces that lie flat on the ground (manifest "flat").
  if (!flat.has(id)) {
    writePng(path.join(outDir, `${id}_shadow.png`), castShadow(img, minX, maxX, minY, maxY, anchor, half, SCALE));
    shadows.push(id);
  }
  done.push(id);
}
for (const id of Object.keys(decorations)) if (!done.includes(id)) console.warn(`[build] decorations: ${id} has no art, using the placeholder`);
for (const id of [...manifest.stand, ...(manifest.flat ?? [])]) if (!decorations[id]) fail(`assets-source/decorations/manifest.json names "${id}", which isn't a decoration`);
writeJson(path.join(GEN_DATA, "decoration-art.json"), done);
writeJson(path.join(GEN_DATA, "decoration-shadows.json"), shadows);
console.log(`[build] decorations: ${done.length} images, ${shadows.length} with shadows`);
