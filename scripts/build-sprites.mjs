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

// ---------------------------------------------------------------- animated dragons
// assets-source/dragons/<id>/idle.png and lie.png are horizontal strips of square frames (PixelLab
// animations; frame 0 is the standing pose). They replace the still sprite above. The sleep loop is
// made here from the last lying frame: its back rises one pixel on the in-breath.
const animDir = path.join(SOURCE, "dragons");
const animManifest = fs.existsSync(path.join(animDir, "manifest.json")) ? JSON.parse(fs.readFileSync(path.join(animDir, "manifest.json"), "utf8")) : null;

function boundsOf(png, ox, f) {
  let minX = f, minY = f, maxX = -1, maxY = -1;
  for (let y = 0; y < f; y++)
    for (let x = 0; x < f; x++)
      if (png.data[(y * png.width + ox + x) * 4 + 3] > 0) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
  return { minX, minY, maxX, maxY };
}

function frames(file, f) {
  const png = readPng(file);
  if (png.height !== f || png.width % f) fail(`${file} must be a strip of ${f}x${f} frames`);
  return { png, count: png.width / f };
}

if (animManifest) {
  const f = animManifest.frameSize, still = animManifest.stillSize, off = animManifest.stillOffset;
  for (const id of fs.readdirSync(animDir).filter((d) => fs.statSync(path.join(animDir, d)).isDirectory())) {
    if (!known.has(id)) fail(`dragons/${id}/ does not match any element in the spreadsheet`);
    const idle = frames(path.join(animDir, id, "idle.png"), f);
    const lie = frames(path.join(animDir, id, "lie.png"), f);
    const total = idle.count + lie.count + 2;
    const sheet = new PNG({ width: total * f, height: f });
    PNG.bitblt(idle.png, sheet, 0, 0, idle.count * f, f, 0, 0);
    PNG.bitblt(lie.png, sheet, 0, 0, lie.count * f, f, idle.count * f, 0);
    // Sleep: the last lying frame, then the same with everything above the body's lower 40% lifted a pixel.
    const restX = (lie.count - 1) * f, a = (idle.count + lie.count) * f, b = a + f;
    PNG.bitblt(lie.png, sheet, restX, 0, f, f, a, 0);
    const rb = boundsOf(lie.png, restX, f);
    const split = Math.round(rb.minY + (rb.maxY - rb.minY) * 0.6);
    for (let y = 0; y < f; y++) {
      const from = y < split ? y + 1 : y;
      for (let x = 0; x < f; x++)
        for (let c = 0; c < 4; c++) sheet.data[(y * sheet.width + b + x) * 4 + c] = lie.png.data[(Math.min(from, f - 1) * lie.png.width + restX + x) * 4 + c];
    }
    writePng(path.join(outDir, `${id}_anim.png`), sheet);
    // The still (book, cards, portraits) is the standing frame cut back to its original canvas.
    const png = new PNG({ width: still, height: still });
    PNG.bitblt(idle.png, png, off[0], off[1], still, still, 0, 0);
    if (sprites[id]) delete sprites[id];
    addSprite(id, png, `dragons/${id}/`);
    sprites[id].anim = {
      file: `generated/dragons/${id}_anim.png`,
      frame: f,
      idle: [0, idle.count],
      lie: [idle.count, lie.count],
      sleep: [idle.count + lie.count, 2],
      bounds: boundsOf(idle.png, 0, f),
      sleepBounds: rb,
      fps: animManifest.fps,
    };
  }
}

const missing = elements.filter((e) => !sprites[e.id]).map((e) => e.name);
if (missing.length) fail(`No sprite for: ${missing.join(", ")}. Add them to a sheet in manifest.json or to sprites/single/.`);

writeJson(path.join(GEN_DATA, "sprites.json"), sprites);
console.log(`[build] sprites: ${Object.keys(sprites).length} dragon sprites (${Object.values(sprites).filter((s) => s.anim).length} animated) written to public/generated/dragons/`);
