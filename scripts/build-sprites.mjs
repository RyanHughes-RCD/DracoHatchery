// Cuts the dragon sprite sheets into one PNG per element (public/generated/dragons/<id>.png)
// and writes src/data/generated/sprites.json. Fails if any element has no sprite.
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import { SOURCE, GEN_DATA, GEN_PUBLIC, elementId, fail, readPng, writePng, writeJson } from "./lib/common.mjs";

const elements = JSON.parse(fs.readFileSync(path.join(GEN_DATA, "elements.json"), "utf8"));
const known = new Set(elements.map((e) => e.id));
const spriteDir = path.join(SOURCE, "sprites");
const manifest = JSON.parse(fs.readFileSync(path.join(spriteDir, "manifest.json"), "utf8"));
const size = manifest.cellSize;
const outDir = path.join(GEN_PUBLIC, "dragons");
fs.rmSync(outDir, { recursive: true, force: true });

const sprites = {};

function addSprite(id, png, source) {
  // Measure the opaque area so the game can stand the dragon on its feet.
  let minX = size, minY = size, maxX = -1, maxY = -1;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      if (png.data[(y * size + x) * 4 + 3] > 0) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
  if (maxX < 0) fail(`Sprite for "${id}" (${source}) is empty`);
  writePng(path.join(outDir, `${id}.png`), png);
  const facing = manifest.facingOverrides?.[id] ?? manifest.defaultFacing ?? "left";
  sprites[id] = { file: `generated/dragons/${id}.png`, size, facing, bounds: { minX, minY, maxX, maxY }, source };
}

for (const sheet of manifest.sheets) {
  const file = path.join(spriteDir, sheet.file);
  if (!fs.existsSync(file)) fail(`Sprite sheet ${sheet.file} listed in manifest.json is missing`);
  const img = readPng(file);
  if (img.width !== sheet.columns * size || img.height !== sheet.rows * size) {
    fail(`${sheet.file} is ${img.width}x${img.height}, expected ${sheet.columns * size}x${sheet.rows * size}`);
  }
  sheet.elements.forEach((name, i) => {
    if (!name) return;
    const id = elementId(name);
    if (!known.has(id)) fail(`${sheet.file} cell ${i + 1} is "${name}", which is not in the spreadsheet`);
    if (sprites[id]) fail(`"${name}" appears in more than one sprite sheet cell`);
    const cx = (i % sheet.columns) * size, cy = Math.floor(i / sheet.columns) * size;
    const png = new PNG({ width: size, height: size });
    PNG.bitblt(img, png, cx, cy, size, size, 0, 0);
    addSprite(id, png, `${sheet.file}#${i + 1}`);
  });
}

const singleDir = path.join(spriteDir, "single");
if (fs.existsSync(singleDir)) {
  for (const f of fs.readdirSync(singleDir).filter((f) => f.endsWith(".png"))) {
    const id = elementId(path.basename(f, ".png"));
    if (!known.has(id)) fail(`single/${f} does not match any element in the spreadsheet`);
    const png = readPng(path.join(singleDir, f));
    if (png.width !== size || png.height !== size) fail(`single/${f} must be ${size}x${size}`);
    addSprite(id, png, `single/${f}`);
  }
}

const missing = elements.filter((e) => !sprites[e.id]).map((e) => e.name);
if (missing.length) fail(`No sprite for: ${missing.join(", ")}. Add them to a sheet in manifest.json or to sprites/single/.`);

writeJson(path.join(GEN_DATA, "sprites.json"), sprites);
console.log(`[build] sprites: ${Object.keys(sprites).length} dragon sprites written to public/generated/dragons/`);
