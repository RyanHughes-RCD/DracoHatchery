// Turns the ground tile sheet (assets-source/ground/) into the map's 64x32 diamond tiles:
// each block's grassy top face is resampled onto a flat diamond and darkened by the manifest's
// shade. Writes public/generated/tiles/<id>.png and src/data/generated/ground.json.
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import { SOURCE, GEN_DATA, GEN_PUBLIC, fail, readPng, writePng, writeJson } from "./lib/common.mjs";

const dir = path.join(SOURCE, "ground");
const m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
const file = path.join(dir, m.sheet.file);
if (!fs.existsSync(file)) fail(`Ground sheet ${m.sheet.file} is missing`);
const img = readPng(file);
const { cellSize: n, columns, rows } = m.sheet;
if (img.width !== columns * n || img.height !== rows * n) fail(`${m.sheet.file} is ${img.width}x${img.height}, expected ${columns * n}x${rows * n}`);
const [T, L, R] = [m.topFace.top, m.topFace.left, m.topFace.right];

const W = 64, H = 32;
function tile(cell, shade) {
  const ox = (cell % columns) * n, oy = Math.floor(cell / columns) * n;
  const out = new PNG({ width: W, height: H });
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      // Position inside the diamond: u runs top->right edge, v runs top->left edge.
      const a = (x + 0.5) / (W / 2) - 1, b = (y + 0.5) / (H / 2) - 1;
      if (Math.abs(a) + Math.abs(b) > 1) continue;
      const u = (b + a) / 2 + 0.5, v = (b - a) / 2 + 0.5;
      const sx = Math.min(n - 1, Math.max(0, Math.floor(T[0] + u * (R[0] - T[0]) + v * (L[0] - T[0]))));
      const sy = Math.min(n - 1, Math.max(0, Math.floor(T[1] + u * (R[1] - T[1]) + v * (L[1] - T[1]))));
      const s = ((oy + sy) * img.width + ox + sx) * 4, d = (y * W + x) * 4;
      if (img.data[s + 3] === 0) continue;
      for (let k = 0; k < 3; k++) out.data[d + k] = Math.round(img.data[s + k] * shade);
      out.data[d + 3] = 255;
    }
  return out;
}

const outDir = path.join(GEN_PUBLIC, "tiles");
fs.rmSync(outDir, { recursive: true, force: true });
const ground = {};
for (const kind of ["clearing", "forest"]) {
  const { shade, cells } = m[kind];
  ground[kind] = [];
  for (const [cell, weight] of Object.entries(cells)) {
    const c = Number(cell);
    if (!(c >= 0 && c < columns * rows)) fail(`Ground cell ${cell} is outside the sheet`);
    const id = `${kind}_${c}`;
    writePng(path.join(outDir, `${id}.png`), tile(c, shade));
    ground[kind].push({ id, weight });
  }
}
writeJson(path.join(GEN_DATA, "ground.json"), ground);
console.log(`[build] ground: ${ground.clearing.length} clearing and ${ground.forest.length} forest tiles`);
