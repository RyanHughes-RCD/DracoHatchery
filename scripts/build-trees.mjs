// Cuts the tree sheets (assets-source/trees/) into one PNG per tree:
//   forest trees      -> public/generated/trees/<id>.png
//   tree decorations  -> public/generated/decorations/<id>.png
// Each tree is cropped to its pixels and centred on the base of its trunk, so the bottom-centre of
// the image is where the tree stands. Decorations get a few transparent rows underneath, so the
// trunk sits in the middle of its tile rather than on the tile's front corner.
// Also writes src/data/generated/trees.json (forest ids and weights, decoration ids).
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import { ROOT, SOURCE, GEN_DATA, GEN_PUBLIC, fail, readPng, writePng, writeJson } from "./lib/common.mjs";

const DECO_PAD = 14;
const dir = path.join(SOURCE, "trees");
const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
const decorations = JSON.parse(fs.readFileSync(path.join(ROOT, "src", "data", "buildings.json"), "utf8")).decorations;

const sheets = {};
for (const [name, sh] of Object.entries(manifest.sheets)) {
  const file = path.join(dir, sh.file);
  if (!fs.existsSync(file)) fail(`Tree sheet ${sh.file} listed in assets-source/trees/manifest.json is missing`);
  const img = readPng(file);
  if (img.width !== sh.columns * sh.cellSize || img.height !== sh.rows * sh.cellSize)
    fail(`${sh.file} is ${img.width}x${img.height}, expected ${sh.columns * sh.cellSize}x${sh.rows * sh.cellSize}`);
  sheets[name] = { ...sh, img };
}

function cut(id, [name, cell], padBottom) {
  const sh = sheets[name];
  if (!sh) fail(`Tree "${id}" uses sheet "${name}", which isn't in the manifest`);
  if (cell < 0 || cell >= sh.columns * sh.rows) fail(`Tree "${id}": cell ${cell} is outside ${sh.file}`);
  const ox = (cell % sh.columns) * sh.cellSize, oy = Math.floor(cell / sh.columns) * sh.cellSize, n = sh.cellSize;
  const a = (x, y) => sh.img.data[((oy + y) * sh.img.width + ox + x) * 4 + 3];
  let minX = n, maxX = -1, minY = n, maxY = -1;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      if (a(x, y) > 0) (minX = Math.min(minX, x), maxX = Math.max(maxX, x), minY = Math.min(minY, y), maxY = Math.max(maxY, y));
  if (maxX < 0) fail(`Tree "${id}": cell ${cell} of ${sh.file} is empty`);
  // The trunk: the middle of the opaque pixels in the bottom two rows.
  let sum = 0, count = 0;
  for (let y = Math.max(minY, maxY - 1); y <= maxY; y++) for (let x = minX; x <= maxX; x++) if (a(x, y) > 0) (sum += x + 0.5, count++);
  const cx = sum / count;
  const half = Math.ceil(Math.max(cx - minX, maxX + 1 - cx));
  const w = half * 2, h = maxY - minY + 1 + padBottom;
  const shift = half - Math.round(cx); // destination x = source x + shift
  const out = new PNG({ width: w, height: h });
  for (let y = minY; y <= maxY; y++)
    for (let x = minX; x <= maxX; x++) {
      const dx = x + shift;
      if (dx < 0 || dx >= w) continue;
      const s = ((oy + y) * sh.img.width + ox + x) * 4, d = ((y - minY) * w + dx) * 4;
      sh.img.data.copy(out.data, d, s, s + 4);
    }
  return out;
}

const treesOut = path.join(GEN_PUBLIC, "trees"), decoOut = path.join(GEN_PUBLIC, "decorations");
fs.rmSync(treesOut, { recursive: true, force: true });
fs.rmSync(decoOut, { recursive: true, force: true });

const forest = [];
for (const [id, [name, cell, weight]] of Object.entries(manifest.forest)) {
  if (!(weight > 0)) fail(`Forest tree "${id}" needs a weight above 0`);
  writePng(path.join(treesOut, `${id}.png`), cut(id, [name, cell], 0));
  forest.push({ id, weight });
}
const decoIds = [];
for (const [id, ref] of Object.entries(manifest.decorations)) {
  if (!decorations[id]) fail(`assets-source/trees/manifest.json maps decoration "${id}", which isn't in buildings.json`);
  writePng(path.join(decoOut, `${id}.png`), cut(id, ref, DECO_PAD));
  decoIds.push(id);
}
writeJson(path.join(GEN_DATA, "trees.json"), { forest, decorations: decoIds });
console.log(`[build] trees: ${forest.length} forest trees, ${decoIds.length} tree decorations`);
