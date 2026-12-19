// Egg art: assets-source/eggs/<element>.png, scaled 2x (nearest) and cropped to its pixels, into
// public/generated/eggs/. Writes src/data/generated/eggs.json (elements that have an egg).
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import { SOURCE, GEN_DATA, GEN_PUBLIC, fail, readPng, writePng, writeJson } from "./lib/common.mjs";

const SCALE = 2;
const dir = path.join(SOURCE, "eggs");
const elements = new Set(JSON.parse(fs.readFileSync(path.join(GEN_DATA, "elements.json"), "utf8")).map((e) => e.id));
const outDir = path.join(GEN_PUBLIC, "eggs");
fs.rmSync(outDir, { recursive: true, force: true });
const done = [];
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".png")).sort()) {
  const id = file.slice(0, -4);
  if (!elements.has(id)) fail(`assets-source/eggs/${file} doesn't name an element`);
  const img = readPng(path.join(dir, file));
  let minX = img.width, maxX = -1, minY = img.height, maxY = -1;
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++)
      if (img.data[(y * img.width + x) * 4 + 3] > 0) (minX = Math.min(minX, x), maxX = Math.max(maxX, x), minY = Math.min(minY, y), maxY = Math.max(maxY, y));
  if (maxX < 0) fail(`${file} is empty`);
  const w = (maxX - minX + 1) * SCALE, h = (maxY - minY + 1) * SCALE;
  const out = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const s = ((minY + Math.floor(y / SCALE)) * img.width + minX + Math.floor(x / SCALE)) * 4;
      img.data.copy(out.data, (y * w + x) * 4, s, s + 4);
    }
  writePng(path.join(outDir, file), out);
  done.push(id);
}
for (const e of elements) if (!done.includes(e)) console.warn(`[build] eggs: ${e} has no egg, using the plain one`);
writeJson(path.join(GEN_DATA, "eggs.json"), done);
console.log(`[build] eggs: ${done.length} images`);
