// Cuts the item icon sheets (assets-source/items/) into one PNG per item in
// public/generated/items/<id>.png, at the sheet's own cell size (24 or 32 px). Items without a
// sheet icon use assets-source/items/single/<id>.png if there is one, else their 16px placeholder. The game always shows item icons in a 32 or 64 point box,
// which is a whole number of screen pixels per art pixel on a 3x phone for 16, 24 and 32 px art.
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import { ROOT, SOURCE, GEN_PUBLIC, fail, readPng, writePng } from "./lib/common.mjs";

const dir = path.join(SOURCE, "items");
const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
const items = JSON.parse(fs.readFileSync(path.join(ROOT, "src", "data", "items.json"), "utf8")).items;
const outDir = path.join(GEN_PUBLIC, "items");
fs.rmSync(outDir, { recursive: true, force: true });

const sheets = {};
for (const [name, sh] of Object.entries(manifest.sheets)) {
  const file = path.join(dir, sh.file);
  if (!fs.existsSync(file)) fail(`Item sheet ${sh.file} listed in assets-source/items/manifest.json is missing`);
  const img = readPng(file);
  if (img.width !== sh.columns * sh.cellSize || img.height !== sh.rows * sh.cellSize)
    fail(`${sh.file} is ${img.width}x${img.height}, expected ${sh.columns * sh.cellSize}x${sh.rows * sh.cellSize}`);
  sheets[name] = { ...sh, img };
}

/** Copy a w x h block of src at (sx, sy) into a new PNG. */
function crop(src, sx, sy, w, h) {
  const out = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) src.data.copy(out.data, y * w * 4, ((sy + y) * src.width + sx) * 4, ((sy + y) * src.width + sx + w) * 4);
  return out;
}

const ids = new Set(items.map((i) => i.id));
for (const id of Object.keys(manifest.icons)) if (!ids.has(id)) fail(`assets-source/items/manifest.json maps "${id}", which isn't in items.json`);

let fromSheets = 0;
let fromSingles = 0;
for (const it of items) {
  const ref = manifest.icons[it.id];
  let icon;
  if (ref) {
    const [name, cell] = ref;
    const sh = sheets[name];
    if (!sh) fail(`Item "${it.id}" uses sheet "${name}", which isn't in the manifest`);
    if (cell < 0 || cell >= sh.columns * sh.rows) fail(`Item "${it.id}": cell ${cell} is outside ${sh.file}`);
    const sx = (cell % sh.columns) * sh.cellSize, sy = Math.floor(cell / sh.columns) * sh.cellSize;
    icon = crop(sh.img, sx, sy, sh.cellSize, sh.cellSize);
    fromSheets++;
  } else if (fs.existsSync(path.join(dir, "single", `${it.id}.png`))) {
    icon = readPng(path.join(dir, "single", `${it.id}.png`));
    fromSingles++;
  } else {
    const ph = path.join(ROOT, "public", "art", "items", `${it.id}.png`);
    if (!fs.existsSync(ph)) fail(`Item "${it.id}" has no sheet icon and no placeholder (run npm run placeholders)`);
    icon = readPng(ph);
  }
  writePng(path.join(outDir, `${it.id}.png`), icon);
}
console.log(`[build] items: ${fromSheets} icons from sheets, ${fromSingles} single icons, ${items.length - fromSheets - fromSingles} placeholders, written to public/generated/items/`);
