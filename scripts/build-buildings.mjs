// Cuts building art sheets (assets-source/buildings/) into public/generated/buildings/<id>_<level>.png.
// Each building is centred and its lowest pixel put on the bottom row of a 128x128 image, so the
// image's bottom centre is the front corner of its 2x2 lot. Writes src/data/generated/building-art.json.
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import { ROOT, SOURCE, GEN_DATA, GEN_PUBLIC, fail, readPng, writePng, writeJson } from "./lib/common.mjs";

const dir = path.join(SOURCE, "buildings");
const m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
const buildings = JSON.parse(fs.readFileSync(path.join(ROOT, "src", "data", "buildings.json"), "utf8")).buildings;
const sheets = {};
for (const [name, sh] of Object.entries(m.sheets)) {
  const file = path.join(dir, sh.file);
  if (!fs.existsSync(file)) fail(`Building sheet ${sh.file} is missing`);
  const img = readPng(file);
  if (img.width !== sh.columns * sh.cellSize || img.height !== sh.rows * sh.cellSize) fail(`${sh.file} has the wrong size`);
  sheets[name] = { ...sh, img };
}
const SIZE = 128;
const outDir = path.join(GEN_PUBLIC, "buildings");
fs.rmSync(outDir, { recursive: true, force: true });
const done = [];
for (const [id, levels] of Object.entries(m.levels)) {
  if (!buildings[id]) fail(`assets-source/buildings/manifest.json names "${id}", which isn't in buildings.json`);
  for (const [lvl, [name, cell]] of Object.entries(levels)) {
    if (!(Number(lvl) >= 1 && Number(lvl) < buildings[id].levels.length)) fail(`${id} has no level ${lvl}`);
    const sh = sheets[name];
    if (!sh) fail(`${id} level ${lvl} uses unknown sheet "${name}"`);
    const c = sh.cellSize, ox = (cell % sh.columns) * c, oy = Math.floor(cell / sh.columns) * c;
    let minX = c, maxX = -1, maxY = -1, minY = c;
    for (let y = 0; y < c; y++)
      for (let x = 0; x < c; x++)
        if (sh.img.data[((oy + y) * sh.img.width + ox + x) * 4 + 3] > 0) (minX = Math.min(minX, x), maxX = Math.max(maxX, x), minY = Math.min(minY, y), maxY = Math.max(maxY, y));
    if (maxX < 0) fail(`${id} level ${lvl}: cell ${cell} is empty`);
    const w = Math.max(SIZE, maxX - minX + 1), h = Math.max(SIZE, maxY - minY + 1);
    const dx = Math.round(w / 2 - (minX + maxX + 1) / 2), dy = h - 1 - maxY;
    const out = new PNG({ width: w, height: h });
    for (let y = minY; y <= maxY; y++)
      for (let x = minX; x <= maxX; x++) {
        const s = ((oy + y) * sh.img.width + ox + x) * 4;
        sh.img.data.copy(out.data, ((y + dy) * w + x + dx) * 4, s, s + 4);
      }
    writePng(path.join(outDir, `${id}_${lvl}.png`), out);
    done.push(`${id}_${lvl}`);
  }
}
writeJson(path.join(GEN_DATA, "building-art.json"), done);
console.log(`[build] buildings: ${done.length} images from sheets`);
