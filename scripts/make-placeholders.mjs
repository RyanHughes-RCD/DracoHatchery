// Draws simple pastel pixel-art placeholders into public/art/ and app icons into public/icons/.
// Existing files are NOT overwritten, so you can replace any PNG with real art and re-run safely.
// Use --force to redraw everything.
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import { ROOT, SOURCE, readPng, writePng } from "./lib/common.mjs";

const FORCE = process.argv.includes("--force");
const ART = path.join(ROOT, "public", "art");
const ICONS = path.join(ROOT, "public", "icons");

// ---------------------------------------------------------------- tiny raster helpers
const hex = (h, a = 255) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), a];

class Canvas {
  constructor(w, h) { this.w = w; this.h = h; this.px = new Array(w * h).fill(null); }
  get(x, y) { return x < 0 || y < 0 || x >= this.w || y >= this.h ? null : this.px[y * this.w + x]; }
  set(x, y, c) { if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px[y * this.w + x] = c; }
  rect(x, y, w, h, c) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, c); }
  // Filled circle with simple top-left light / bottom-right shade.
  ball(cx, cy, r, base, light, shade) {
    for (let y = Math.floor(cy - r); y <= cy + r; y++)
      for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        if (dx * dx + dy * dy > r * r) continue;
        const d = Math.sqrt(dx * dx + dy * dy) / r, t = (dx + dy) / (r * 1.4);
        this.set(x, y, t < -0.25 && d > 0.55 ? light : t > 0.2 && d > 0.6 ? shade : base);
      }
  }
  ellipse(cx, cy, rx, ry, c) {
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++)
      for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
        const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.set(x, y, c);
      }
  }
  outline(c) {
    const add = [];
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++)
        if (!this.get(x, y) && (this.get(x - 1, y) || this.get(x + 1, y) || this.get(x, y - 1) || this.get(x, y + 1))) add.push([x, y]);
    for (const [x, y] of add) this.set(x, y, c);
  }
  png() {
    const p = new PNG({ width: this.w, height: this.h });
    this.px.forEach((c, i) => { if (c) p.data.set(c, i * 4); });
    return p;
  }
}

// Seeded random so placeholders are stable between runs.
let seed = 1234;
const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

function save(rel, canvasOrPng, dir = ART) {
  const file = path.join(dir, rel);
  if (fs.existsSync(file) && !FORCE) return;
  writePng(file, canvasOrPng instanceof Canvas ? canvasOrPng.png() : canvasOrPng);
  console.log(`[placeholders] wrote ${path.relative(ROOT, file)}`);
}

// ---------------------------------------------------------------- ground tiles (64x32 isometric diamonds)
function diamond(c, fill) {
  for (let y = 0; y < 32; y++) {
    const r = y < 16 ? y : 31 - y;
    const half = 2 * (r + 1);
    for (let x = 32 - half; x < 32 + half; x++) c.set(x, y, fill(x, y));
  }
}
function tile(name, base, speckles, density) {
  seed = name.length * 977;
  const c = new Canvas(64, 32);
  diamond(c, () => base);
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 64; x++)
      if (c.get(x, y) && rand() < density) c.set(x, y, speckles[Math.floor(rand() * speckles.length)]);
  save(`tiles/${name}.png`, c);
}
tile("clearing_a", hex("#bfe5a4"), [hex("#b0dc95"), hex("#cdebb6")], 0.08);
tile("clearing_b", hex("#bae1a0"), [hex("#acd892"), hex("#c9eab2"), hex("#f6e7a8")], 0.07);
tile("forest_a", hex("#93c79c"), [hex("#86bb90"), hex("#9fd1a6")], 0.1);
tile("forest_b", hex("#8ec397"), [hex("#80b68a"), hex("#a3cfa0")], 0.12);

// ---------------------------------------------------------------- trees (anchor: bottom centre)
function tree(name, w, h, trunkH, blobs, colors) {
  const c = new Canvas(w, h);
  const tx = Math.floor(w / 2) - 3;
  const top = Math.floor(Math.max(...blobs.map(([, y, r]) => y + r))) - 6;
  c.rect(tx, top, 6, h - 1 - top, hex("#a7826a"));
  c.rect(tx + 4, top, 2, h - 1 - top, hex("#8a6a56"));
  c.rect(tx - 1, h - 3, 8, 2, hex("#8a6a56"));
  for (const [x, y, r] of blobs) c.ball(x, y, r, colors[0], colors[1], colors[2]);
  c.outline(hex("#3f6457"));
  save(`trees/${name}.png`, c);
}
tree("tree_round", 48, 72, 18, [[24, 26, 17], [14, 36, 11], [34, 36, 11], [24, 14, 11]], [hex("#7cc796"), hex("#a4e0b5"), hex("#5ea97d")]);
tree("tree_pine", 40, 76, 12, [[20, 56, 15], [20, 42, 12], [20, 29, 9], [20, 18, 6]], [hex("#68b39b"), hex("#8fd3bb"), hex("#4f9483")]);
tree("tree_blossom", 48, 70, 18, [[24, 26, 16], [13, 35, 11], [35, 35, 11], [24, 15, 10]], [hex("#f5bcd0"), hex("#fde0ea"), hex("#e19ab4")]);
tree("tree_mint", 44, 64, 14, [[22, 28, 15], [13, 36, 9], [31, 36, 9]], [hex("#9ad6b4"), hex("#c3ecd3"), hex("#76b996")]);

// ---------------------------------------------------------------- small decor
{
  const c = new Canvas(24, 16);
  c.ball(12, 9, 7, hex("#8fd0a0"), hex("#b5e6c2"), hex("#6eb383"));
  c.ball(6, 11, 4, hex("#8fd0a0"), hex("#b5e6c2"), hex("#6eb383"));
  c.ball(18, 11, 4, hex("#8fd0a0"), hex("#b5e6c2"), hex("#6eb383"));
  c.outline(hex("#3f6457"));
  save("decor/bush.png", c);
}
{
  const c = new Canvas(16, 12);
  seed = 77;
  for (const [x, y, col] of [[3, 4, "#f7a8c4"], [9, 3, "#fff1a8"], [12, 7, "#c9b6f2"], [5, 8, "#a8d8f7"]]) {
    c.set(x, y + 1, hex("#6eb383")); c.set(x, y + 2, hex("#6eb383"));
    c.rect(x - 1, y - 1, 3, 2, hex(col)); c.set(x, y - 2, hex(col));
  }
  save("decor/flowers.png", c);
}
{
  const c = new Canvas(20, 14);
  c.ball(10, 8, 6, hex("#d9d4e6"), hex("#f0edf7"), hex("#b5afc6"));
  c.ball(15, 10, 3, hex("#d9d4e6"), hex("#f0edf7"), hex("#b5afc6"));
  c.outline(hex("#6b6680"));
  save("decor/rock.png", c);
}
{
  const c = new Canvas(14, 14);
  c.rect(6, 7, 3, 5, hex("#fff6ea"));
  c.ellipse(7, 6, 6, 4, hex("#f49ab0"));
  c.set(5, 5, hex("#fff6ea")); c.set(9, 4, hex("#fff6ea"));
  c.outline(hex("#7a4a5a"));
  save("decor/mushroom.png", c);
}

// ---------------------------------------------------------------- dragon helpers
{
  const c = new Canvas(44, 14);
  c.ellipse(22, 7, 21, 6, [40, 70, 60, 70]);
  save("fx/shadow.png", c);
}
{
  // Selection marker: small bouncing down-arrow.
  const c = new Canvas(11, 9);
  const col = hex("#fff3b0");
  for (let y = 0; y < 6; y++) c.rect(y, y, 11 - 2 * y, 1, col);
  c.outline(hex("#8a6a3a"));
  save("fx/select.png", c);
}

// ---------------------------------------------------------------- app icons from the Fire dragon sprite
{
  const sheet = readPng(path.join(SOURCE, "sprites", "sheet-1.png"));
  const icon = (size, scale, file, bg) => {
    const p = new PNG({ width: size, height: size });
    for (let i = 0; i < size * size; i++) p.data.set(bg, i * 4);
    const off = Math.floor((size - 64 * scale) / 2);
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 64; x++) {
        const s = (y * sheet.width + x) * 4;
        if (sheet.data[s + 3] === 0) continue;
        for (let j = 0; j < scale; j++)
          for (let i = 0; i < scale; i++) p.data.set(sheet.data.subarray(s, s + 4), ((off + y * scale + j) * size + off + x * scale + i) * 4);
      }
    save(file, p, ICONS);
  };
  const bg = hex("#cdeedd");
  icon(180, 2, "apple-touch-icon.png", bg);
  icon(192, 2, "icon-192.png", bg);
  icon(512, 6, "icon-512.png", bg);
  icon(512, 5, "icon-maskable-512.png", bg);
}
