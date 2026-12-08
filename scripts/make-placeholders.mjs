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

// ---------------------------------------------------------------- 16x16 icons: items and stats
const OUT = hex("#4b3f5e");
const W = hex("#ffffff");
const icons = {
  fish(c, [a, b]) {
    c.ellipse(7, 8, 5.5, 3.5, hex(a));
    for (let y = 0; y < 7; y++) c.rect(12, 5 + y, 1 + Math.abs(3 - y) / 1.5, 1, hex(b));
    c.rect(4, 10, 6, 1, hex(b));
    c.set(4, 7, OUT);
  },
  shell(c, [a, b]) {
    c.ellipse(8, 9, 6, 5, hex(a));
    for (let x = 3; x <= 13; x += 2) c.rect(x, 6, 1, 7, hex(b));
    c.rect(6, 13, 4, 2, hex(b));
  },
  kelp(c, [a, b]) {
    for (let y = 2; y < 15; y++) {
      const off = Math.round(Math.sin(y / 2) * 2);
      c.rect(5 + off, y, 2, 1, hex(a));
      c.rect(9 - off, y, 2, 1, hex(b));
    }
  },
  pearl(c, [a, b]) {
    c.ball(8, 8, 5.5, hex(a), W, hex(b));
  },
  drumstick(c, [a, b]) {
    c.ball(9, 7, 5, hex(a), hex("#fbe2c4"), hex(b));
    c.rect(3, 11, 4, 2, hex("#f7f1e6"));
    c.rect(2, 10, 2, 2, hex("#f7f1e6")); c.rect(2, 13, 2, 2, hex("#f7f1e6"));
  },
  meat(c, [a, b]) {
    c.ellipse(8, 8, 6.5, 5, hex(a));
    c.ellipse(8, 8, 4, 2.5, hex(b));
    c.ellipse(9, 8, 1.5, 1.2, hex("#f7f1e6"));
  },
  feather(c, [a, b]) {
    for (let i = 0; i < 11; i++) c.rect(3 + i, 13 - i, 3, 2, hex(a));
    for (let i = 0; i < 11; i++) c.set(3 + i, 14 - i, hex(b));
  },
  tuft(c, [a, b]) {
    c.ball(8, 10, 5, hex(a), hex("#fff1e0"), hex(b));
    c.ball(6, 6, 3, hex(a), hex("#fff1e0"), hex(b));
    c.ball(11, 5, 2.5, hex(a), hex("#fff1e0"), hex(b));
  },
  antler(c, [a, b]) {
    c.rect(4, 4, 2, 11, hex(a));
    c.rect(6, 6, 5, 2, hex(a)); c.rect(10, 3, 2, 4, hex(a));
    c.rect(6, 10, 6, 2, hex(b)); c.rect(11, 8, 2, 3, hex(b));
  },
  berries(c, [a, b]) {
    c.rect(7, 2, 2, 3, hex("#6eb383")); c.rect(9, 2, 3, 2, hex("#8fd0a0"));
    for (const [x, y] of [[5, 8], [10, 8], [7.5, 12]]) c.ball(x, y, 3.2, hex(a), hex("#e8d6fb"), hex(b));
  },
  honeycomb(c, [a, b]) {
    c.rect(2, 4, 12, 9, hex(a));
    for (const [x, y] of [[3, 5], [8, 5], [5, 9], [10, 9]]) { c.rect(x, y, 3, 2, hex(b)); }
    c.rect(4, 13, 2, 2, hex(a));
  },
  acorn(c, [a, b]) {
    c.ellipse(8, 10, 4.5, 4.5, hex(a));
    c.rect(3, 5, 10, 3, hex(b)); c.rect(7, 3, 2, 2, hex(b));
  },
  flower(c, [a, b]) {
    c.rect(7, 9, 2, 6, hex("#6eb383"));
    for (const [x, y] of [[8, 4], [5, 7], [11, 7], [6, 10], [10, 10]]) c.ball(x, y, 2.4, hex(a), W, hex(b));
    c.rect(7, 6, 3, 3, hex("#fff1a8"));
  },
  moss(c, [a, b]) {
    c.ellipse(8, 11, 7, 4, hex(b));
    c.ball(5, 9, 3, hex(a), W, hex(b)); c.ball(10, 8, 3.5, hex(a), W, hex(b));
  },
  spool(c, [a, b]) {
    c.rect(4, 3, 8, 2, hex("#c9a27a")); c.rect(4, 12, 8, 2, hex("#c9a27a"));
    c.rect(5, 5, 6, 7, hex(a));
    for (let y = 5; y < 12; y += 2) c.rect(5, y, 6, 1, hex(b));
  },
  ore(c, [a, b]) {
    c.ball(8, 9, 6, hex(b), hex("#d6d0e2"), hex("#7f788f"));
    for (const [x, y] of [[5, 7], [9, 6], [10, 10], [6, 11]]) c.rect(x, y, 2, 2, hex(a));
  },
  gem(c, [a, b]) {
    for (let y = 0; y < 4; y++) c.rect(5 - y, 4 + y, 6 + 2 * y, 1, hex(a));
    for (let y = 0; y < 6; y++) c.rect(2 + y, 8 + y, 12 - 2 * y, 1, hex(b));
    c.rect(5, 5, 2, 2, W);
  },
  log(c, [a, b]) {
    c.rect(2, 6, 10, 6, hex(a));
    for (let x = 3; x < 12; x += 3) c.rect(x, 7, 1, 4, hex(b));
    c.ellipse(12.5, 9, 2.5, 3.5, hex("#f3dcb8"));
    c.set(12, 9, hex(b));
  },
  drop(c, [a, b]) {
    for (let y = 0; y < 5; y++) c.rect(8 - Math.floor(y / 1.5), 2 + y, 1 + Math.floor(y / 1.5) * 2, 1, hex(a));
    c.ball(8, 10, 4.5, hex(a), W, hex(b));
  },
  // Refined goods
  ingot(c, [a, b]) {
    for (let y = 0; y < 3; y++) c.rect(4 - y, 6 + y, 9 + 2 * y, 1, hex(a));
    c.rect(1, 9, 14, 4, hex(b));
    c.rect(4, 7, 4, 1, W);
  },
  cutgem(c, [a, b]) {
    c.rect(4, 3, 8, 3, hex(a));
    for (let y = 0; y < 7; y++) c.rect(1 + y, 6 + y, 14 - 2 * y, 1, hex(b));
    c.rect(5, 4, 2, 1, W); c.rect(7, 6, 2, 4, hex(a));
  },
  dish(c, [a, b]) {
    c.ellipse(8, 11, 7, 3.5, hex("#f7f1e6"));
    c.ellipse(8, 11, 5, 2, hex("#e3dbcd"));
    c.ellipse(8, 8, 4.5, 3.5, hex(a));
    c.rect(5, 7, 6, 1, hex(b)); c.rect(6, 9, 4, 1, hex(b));
    c.set(7, 6, W);
  },
  fowl(c, [a, b]) {
    c.ellipse(8, 9, 6, 4.5, hex(a));
    c.ellipse(9, 10, 4, 2.5, hex(b));
    c.rect(2, 11, 3, 1, hex("#f7f1e6")); c.rect(11, 12, 3, 1, hex("#f7f1e6"));
  },
  leather(c, [a, b]) {
    c.rect(3, 4, 10, 9, hex(a));
    c.ellipse(13, 8.5, 2, 4.5, hex(b));
    for (let x = 4; x < 12; x += 3) c.rect(x, 4, 1, 9, hex(b));
  },
  bone(c, [a, b]) {
    for (let i = 0; i < 8; i++) c.rect(4 + i, 11 - i, 2, 2, hex(a));
    for (const [x, y] of [[3, 12], [5, 14], [12, 3], [14, 5]]) c.ball(x, y, 1.8, hex(a), W, hex(b));
  },
  // Stat icons
  basket(c) {
    c.rect(3, 8, 10, 6, hex("#d9a874"));
    for (let x = 4; x < 13; x += 2) c.rect(x, 8, 1, 6, hex("#b5845a"));
    c.rect(4, 3, 1, 5, hex("#b5845a")); c.rect(11, 3, 1, 5, hex("#b5845a")); c.rect(5, 2, 6, 1, hex("#b5845a"));
    c.ball(7, 7, 2, hex("#f49ab0"), W, hex("#d06b85"));
  },
  paw(c) {
    const p = hex("#e8a0b4"), d = hex("#c46f88");
    c.ellipse(8, 11, 4, 3, p);
    for (const [x, y] of [[4, 6], [7, 4], [10, 4], [13, 6]]) c.ellipse(x, y, 1.6, 2, d);
  },
  pickaxe(c) {
    for (let i = 0; i < 10; i++) c.rect(4 + i, 13 - i, 2, 1, hex("#b5845a"));
    for (let x = 0; x < 11; x++) c.set(3 + x, 3 + Math.abs(5 - x) / 2.5 | 0, hex("#a8b2c8"));
    for (let x = 0; x < 11; x++) c.set(3 + x, 4 + Math.abs(5 - x) / 2.5 | 0, hex("#8890a8"));
  },
  axe(c) {
    for (let i = 0; i < 12; i++) c.rect(4 + i * 0.5, 2 + i, 2, 1, hex("#b5845a"));
    c.ellipse(10, 5, 3.5, 3, hex("#a8b2c8"));
    c.rect(10, 3, 3, 5, hex("#c9d1e0"));
  },
  hook(c) {
    icons.fish(c, ["#8cc6e8", "#5f9cc6"]);
  },
};

function icon(rel, shape, colors) {
  const c = new Canvas(16, 16);
  icons[shape](c, colors);
  c.outline(OUT);
  save(rel, c);
}

// Only items without a sprite-sheet icon (assets-source/items/manifest.json) need a placeholder.
const itemsDoc = JSON.parse(fs.readFileSync(path.join(ROOT, "src", "data", "items.json"), "utf8"));
const sheetIcons = JSON.parse(fs.readFileSync(path.join(SOURCE, "items", "manifest.json"), "utf8")).icons;
const wanted = new Set();
for (const it of itemsDoc.items) {
  if (sheetIcons[it.id]) continue;
  if (!icons[it.placeholder?.shape]) throw new Error(`No placeholder shape "${it.placeholder?.shape}" for item ${it.id}`);
  icon(`items/${it.id}.png`, it.placeholder.shape, it.placeholder.colors);
  wanted.add(`${it.id}.png`);
}
for (const f of fs.readdirSync(path.join(ART, "items"))) if (!wanted.has(f)) fs.rmSync(path.join(ART, "items", f));
for (const [stat, shape] of Object.entries({ gathering: "basket", hunting: "paw", mining: "pickaxe", logging: "axe", fishing: "hook" })) {
  icon(`stats/${stat}.png`, shape, []);
}
{
  const c = new Canvas(9, 8);
  const r = hex("#f47a9a");
  c.rect(1, 1, 3, 3, r); c.rect(5, 1, 3, 3, r); c.rect(1, 3, 7, 2, r); c.rect(2, 5, 5, 1, r); c.rect(3, 6, 3, 1, r); c.set(4, 7, r);
  c.set(2, 2, W);
  c.outline(hex("#84324a"));
  save("fx/heart.png", c);
}

// ---------------------------------------------------------------- hatchery: egg
{
  // Speckled egg. It gives nothing away about what's inside.
  const c = new Canvas(16, 20);
  c.ellipse(8, 11.5, 6.5, 8, hex("#fbf3e4"));
  for (let y = 4; y < 19; y++) for (let x = 2; x < 15; x++) if (c.get(x, y) && x + y > 21) c.set(x, y, hex("#eadcc6"));
  c.rect(4, 6, 2, 3, hex("#ffffff"));
  for (const [x, y] of [[9, 6], [6, 11], [11, 12], [8, 16], [4, 14], [11, 8]]) c.set(x, y, hex("#c9a3d9"));
  c.outline(hex("#6b5b70"));
  save("fx/egg.png", c);
}

// ---------------------------------------------------------------- M5: buildings (128x128, 2x2 tile footprint)
// The footprint diamond's bottom corner is the bottom-centre pixel of the image.
function poly(c, pts, col) {
  const ys = pts.map((p) => p[1]);
  for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
    const xs = [];
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
      if ((y + 0.5 >= Math.min(y1, y2)) && (y + 0.5 < Math.max(y1, y2))) xs.push(x1 + ((y + 0.5 - y1) * (x2 - x1)) / (y2 - y1));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.round(xs[k]); x < Math.round(xs[k + 1]); x++) c.set(x, y, col);
  }
}
/** An isometric box standing on a diamond (bottom corner at bx,by) with half-width hw. */
function isoBox(c, bx, by, hw, h, cols, roof = "flat", roofH = 0) {
  const hh = hw / 2;
  const B = [bx, by], L = [bx - hw, by - hh], R = [bx + hw, by - hh], T = [bx, by - 2 * hh];
  const up = (p, d = h) => [p[0], p[1] - d];
  poly(c, [L, B, up(B), up(L)], cols.left);
  poly(c, [B, R, up(R), up(B)], cols.right);
  if (roof === "flat") poly(c, [up(L), up(B), up(R), up(T)], cols.top);
  else {
    const apex = [bx, by - hh - h - roofH];
    poly(c, [up(L), up(T), up(R), apex], cols.roofBack ?? cols.top);
    poly(c, [up(L), up(B), apex], cols.top);
    poly(c, [up(B), up(R), apex], cols.roofSide ?? cols.right);
  }
}
function door(c, bx, by, hw, w, h, col) {
  // A door on the left (front-left) wall, near the bottom corner.
  for (let i = 0; i < w; i++) {
    const x = bx - 6 - i, yb = by - 3 - Math.round((6 + i) / 2);
    for (let j = 0; j < h; j++) c.set(x, yb - j, col);
  }
}
const OUTLINE = hex("#4b3f5e");
function building(name, draw) {
  const c = new Canvas(128, 128);
  draw(c);
  c.outline(OUTLINE);
  save(`buildings/${name}.png`, c);
}
const BX = 64, BY = 126;

for (let lvl = 1; lvl <= 3; lvl++) {
  // Gene Pool: a round pool with a stone rim; pillars at level 2, a crystal at level 3.
  building(`gene_pool_${lvl}`, (c) => {
    const rx = 30 + lvl * 6, ry = rx / 2;
    c.ellipse(BX, BY - 30, rx + 5, ry + 3, hex("#c9c3d8"));
    c.ellipse(BX, BY - 30, rx, ry, hex("#7fd0d8"));
    c.ellipse(BX - 6, BY - 33, rx * 0.5, ry * 0.4, hex("#a9e6e8"));
    for (const [x, y] of [[-10, -2], [8, 4], [14, -6]]) c.set(BX + x, BY - 30 + y, hex("#ffffff"));
    if (lvl >= 2) for (const s of [-1, 1]) { c.rect(BX + s * (rx + 2) - 3, BY - 30 - 34, 6, 34, hex("#e6e0f0")); c.rect(BX + s * (rx + 2) - 4, BY - 30 - 37, 8, 4, hex("#c9c3d8")); }
    if (lvl >= 3) { poly(c, [[BX, BY - 92], [BX - 7, BY - 64], [BX, BY - 52], [BX + 7, BY - 64]], hex("#d9b8ff")); poly(c, [[BX, BY - 92], [BX + 7, BY - 64], [BX, BY - 52]], hex("#b48be8")); }
  });
  // Hatchery: a warm wooden hut with a straw roof; taller each level.
  building(`hatchery_${lvl}`, (c) => {
    isoBox(c, BX, BY - 6, 50, 22 + lvl * 6, { left: hex("#e7b98f"), right: hex("#d39d73"), top: hex("#f4dc8c"), roofSide: hex("#e3c46e"), roofBack: hex("#f4dc8c") }, "pyramid", 22 + lvl * 4);
    door(c, BX, BY - 6, 50, 9, 16, hex("#8a6650"));
    if (lvl >= 2) { c.ellipse(BX + 24, BY - 30, 4, 5, hex("#fbf3e4")); }
    if (lvl >= 3) { c.rect(BX + 16, BY - 98, 3, 16, hex("#8a6650")); poly(c, [[BX + 19, BY - 98], [BX + 31, BY - 94], [BX + 19, BY - 90]], hex("#f3a6b9")); }
  });
  // Dragon Nest: a giant woven bowl, on a stone base at level 3.
  building(`nest_${lvl}`, (c) => {
    const rx = 36 + lvl * 6, ry = rx / 2;
    if (lvl >= 3) isoBox(c, BX, BY - 2, 54, 10, { left: hex("#c9c3d8"), right: hex("#b0a9c2"), top: hex("#ddd8e8") });
    const cy = BY - (lvl >= 3 ? 34 : 22);
    c.ellipse(BX, cy, rx, ry, hex("#b88d6a"));
    c.ellipse(BX, cy - 4, rx - 7, ry - 5, hex("#8a6650"));
    seed = 99 + lvl;
    for (let i = 0; i < 140; i++) { const a = rand() * Math.PI * 2, r = 0.8 + rand() * 0.18; c.set(Math.round(BX + Math.cos(a) * rx * r), Math.round(cy + Math.sin(a) * ry * r), rand() < 0.5 ? hex("#d4ad86") : hex("#9c7458")); }
    if (lvl >= 2) for (const x of [-rx + 4, rx - 6]) c.ball(BX + x, cy - 2, 6, hex("#8fd0a0"), hex("#b5e6c2"), hex("#6eb383"));
  });
  // Storehouse: a pastel barn with a slate roof.
  building(`storehouse_${lvl}`, (c) => {
    isoBox(c, BX, BY - 6, 46 + lvl * 2, 22 + lvl * 8, { left: hex("#f3b9c6"), right: hex("#e39cad"), top: hex("#9fb3d9"), roofSide: hex("#8296c2"), roofBack: hex("#9fb3d9") }, "pyramid", 18 + lvl * 3);
    door(c, BX, BY - 6, 48, 12, 18, hex("#fdf8ff"));
    if (lvl >= 2) for (let i = 0; i < 3; i++) c.rect(BX + 14 + i * 9, BY - 30 - i * 4, 5, 5, hex("#fff1b8"));
  });
  // Expedition Gate: two posts and a beam across the path; stone at 2, banner at 3.
  building(`expedition_gate_${lvl}`, (c) => {
    const post = lvl >= 2 ? [hex("#ddd8e8"), hex("#b0a9c2")] : [hex("#c69a74"), hex("#9c7458")];
    const h = 50 + lvl * 8;
    for (const [x, y] of [[BX - 40, BY - 26], [BX + 40, BY - 26]]) { c.rect(x - 5, y - h, 10, h, post[0]); c.rect(x + 2, y - h, 3, h, post[1]); }
    poly(c, [[BX - 50, BY - 26 - h], [BX + 50, BY - 26 - h], [BX + 50, BY - 18 - h], [BX - 50, BY - 18 - h]], post[0]);
    poly(c, [[BX - 30, BY - 14], [BX + 30, BY - 14], [BX + 14, BY - 2], [BX - 14, BY - 2]], hex("#e7d3a8"));
    if (lvl >= 3) { c.rect(BX - 12, BY - 18 - h, 24, 22, hex("#8fd8b8")); poly(c, [[BX - 12, BY + 4 - h], [BX, BY - 4 - h], [BX + 12, BY + 4 - h]], hex("#8fd8b8")); c.ball(BX, BY - 6 - h, 4, hex("#f4c95d"), hex("#fff1b8"), hex("#d9a93a")); }
  });
}
// Refining stations
for (let lvl = 1; lvl <= 3; lvl++) {
  const wood = { left: hex("#d9b48f"), right: hex("#c39a74"), top: hex("#ead1ae") };
  const stone = { left: hex("#c9c3d8"), right: hex("#b0a9c2"), top: hex("#ddd8e8") };
  // Woodcutting Station: an open shed, a log pile and a saw.
  building(`woodcutting_${lvl}`, (c) => {
    isoBox(c, BX - 14, BY - 14, 34, 14 + lvl * 8, { ...wood, roofSide: hex("#8fc49a"), top: hex("#a8d8b2"), roofBack: hex("#a8d8b2") }, "pyramid", 14 + lvl * 2);
    for (let i = 0; i < 2 + lvl; i++) for (let j = 0; j <= i % 2; j++) { c.rect(BX + 14 + j * 10, BY - 20 - i * 7, 22, 7, hex("#b88d6a")); c.ellipse(BX + 36 + j * 10, BY - 17 - i * 7, 3, 3.5, hex("#f3dcb8")); }
    poly(c, [[BX - 46, BY - 30], [BX - 26, BY - 40], [BX - 26, BY - 34], [BX - 46, BY - 24]], hex("#d6dbe6"));
    if (lvl >= 3) c.rect(BX - 30, BY - 70 - lvl * 6, 4, 12, hex("#8a6650"));
  });
  // Cookery: a cosy hut with a chimney and a pot outside.
  building(`cookery_${lvl}`, (c) => {
    isoBox(c, BX - 6, BY - 8, 42 + lvl * 2, 20 + lvl * 6, { left: hex("#f6d2c4"), right: hex("#e7b6a5"), top: hex("#e3826e"), roofSide: hex("#c9604f"), roofBack: hex("#e3826e") }, "pyramid", 16 + lvl * 3);
    c.rect(BX + 10, BY - 76 - lvl * 9, 8, 22, hex("#b0a9c2"));
    for (let i = 0; i < lvl; i++) c.ball(BX + 16 + i * 5, BY - 84 - lvl * 9 - i * 6, 3 + i, hex("#f3eff8"), W, hex("#d9d4e6"));
    c.ellipse(BX + 38, BY - 18, 10, 7, hex("#6b6680")); c.ellipse(BX + 38, BY - 22, 8, 3, hex("#f7d36b"));
    door(c, BX - 6, BY - 8, 44, 8, 14, hex("#8a6650"));
  });
  // Smelting Station: a stone furnace with a glowing mouth.
  building(`smelter_${lvl}`, (c) => {
    isoBox(c, BX, BY - 8, 40, 26 + lvl * 6, stone);
    c.rect(BX - 6, BY - 70 - lvl * 6, 12, 26, hex("#9f98b3"));
    c.ellipse(BX - 18, BY - 26, 9, 8, hex("#f49a5d")); c.ellipse(BX - 18, BY - 24, 5, 4, hex("#fff1a8"));
    for (let i = 0; i < lvl; i++) c.rect(BX + 22 + i * 6, BY - 30 - i * 3, 5, 3, hex("#f7d36b"));
  });
  // Gem Refinery: a lilac workshop with a big crystal on top.
  building(`gem_refinery_${lvl}`, (c) => {
    isoBox(c, BX, BY - 8, 42, 22 + lvl * 5, { left: hex("#e3d8f3"), right: hex("#cfc0ea"), top: hex("#b48be8"), roofSide: hex("#9a6fd6"), roofBack: hex("#b48be8") }, "pyramid", 14);
    const h = 18 + lvl * 6, top = BY - 70 - lvl * 5;
    poly(c, [[BX, top - h], [BX - 8, top], [BX, top + 8], [BX + 8, top]], hex("#d9f3ff"));
    poly(c, [[BX, top - h], [BX + 8, top], [BX, top + 8]], hex("#9fd6ea"));
    door(c, BX, BY - 8, 42, 8, 14, hex("#6b5a8a"));
  });
  // Leatherworking Station: a tent and a drying rack with a hide.
  building(`leatherworks_${lvl}`, (c) => {
    poly(c, [[BX - 44, BY - 16], [BX - 8, BY - 74 - lvl * 6], [BX + 8, BY - 10]], hex("#e7d3a8"));
    poly(c, [[BX + 8, BY - 10], [BX - 8, BY - 74 - lvl * 6], [BX + 22, BY - 22]], hex("#d4bf91"));
    for (const x of [BX + 26, BX + 54]) c.rect(x, BY - 58, 3, 40, hex("#8a6650"));
    c.rect(BX + 24, BY - 60, 34, 3, hex("#8a6650"));
    c.rect(BX + 30, BY - 56, 22, 18 + lvl * 3, lvl >= 3 ? hex("#9ac48a") : hex("#c69a74"));
  });
  // Bonecarver: a hut with antlers over the door.
  building(`bonecarver_${lvl}`, (c) => {
    isoBox(c, BX, BY - 8, 44, 20 + lvl * 6, { left: hex("#efe7d6"), right: hex("#dcd0b8"), top: hex("#a7826a"), roofSide: hex("#8a6650"), roofBack: hex("#a7826a") }, "pyramid", 16 + lvl * 2);
    const y = BY - 62 - lvl * 6;
    for (const s2 of [-1, 1]) { c.rect(BX + s2 * 4 - 1, y - 10, 3, 12, hex("#f7f1e6")); c.rect(BX + s2 * 10 - 1, y - 16, 3, 8, hex("#f7f1e6")); c.rect(BX + Math.min(s2 * 4, s2 * 10), y - 10, 7, 2, hex("#f7f1e6")); }
    door(c, BX, BY - 8, 44, 8, 14, hex("#6b5a50"));
  });
}
building("lot", (c) => {
  // An empty, roped-off plot with a little sign.
  for (let i = 0; i < 64; i += 4) for (const [ax, ay, bx2, by2] of [[BX - 56, BY - 34, BX, BY - 6], [BX, BY - 6, BX + 56, BY - 34], [BX + 56, BY - 34, BX, BY - 62], [BX, BY - 62, BX - 56, BY - 34]]) {
    const t = i / 64; c.rect(Math.round(ax + (bx2 - ax) * t), Math.round(ay + (by2 - ay) * t), 2, 1, hex("#fdf8ff"));
  }
  c.rect(BX - 2, BY - 52, 4, 22, hex("#9c7458"));
  c.rect(BX - 12, BY - 60, 24, 12, hex("#e7d3a8"));
  c.rect(BX - 8, BY - 56, 16, 2, hex("#9c7458"));
});
building("construction", (c) => {
  isoBox(c, BX, BY - 6, 50, 34, { left: hex("#e7d3a8"), right: hex("#d4bf91"), top: hex("#f1e4c3") });
  for (const x of [BX - 50, BX - 20, BX + 20, BX + 50]) c.rect(x - 2, BY - 90, 4, 74, hex("#9c7458"));
  for (const y of [BY - 70, BY - 46]) c.rect(BX - 52, y, 104, 4, hex("#c69a74"));
  for (let i = 0; i < 6; i++) c.rect(BX - 40 + i * 14, BY - 24 - (i % 2) * 6, 8, 6, hex("#f4c95d"));
});

// ---------------------------------------------------------------- M5: decorations (64x64, one tile, bottom corner = bottom-centre)
function decoArt(name, draw) {
  const c = new Canvas(64, 64);
  draw(c);
  c.outline(OUTLINE);
  save(`decorations/${name}.png`, c);
}
decoArt("lantern", (c) => {
  c.ellipse(32, 54, 8, 4, hex("#c9c3d8"));
  c.rect(30, 22, 4, 32, hex("#6b6680"));
  c.rect(25, 12, 14, 12, hex("#fff1b8")); c.rect(25, 10, 14, 3, hex("#6b6680")); c.rect(29, 14, 6, 8, hex("#f4c95d"));
});
decoArt("flower_bed", (c) => {
  poly(c, [[32, 62], [6, 49], [32, 36], [58, 49]], hex("#a7826a"));
  seed = 5;
  for (let i = 0; i < 14; i++) { const x = 14 + Math.round(rand() * 36), y = 42 + Math.round(rand() * 14); c.set(x, y + 1, hex("#6eb383")); c.rect(x - 1, y - 1, 3, 2, [hex("#f7a8c4"), hex("#fff1a8"), hex("#c9b6f2"), hex("#a8d8f7")][i % 4]); }
});
decoArt("stone_path", (c) => {
  for (const [x, y] of [[18, 52], [32, 46], [46, 54]]) c.ellipse(x, y, 8, 4, hex("#ddd8e8"));
});
decoArt("pond", (c) => {
  c.ellipse(32, 50, 27, 12, hex("#c9c3d8"));
  c.ellipse(32, 50, 23, 9, hex("#7fd0d8"));
  c.ellipse(24, 49, 5, 3, hex("#8fd0a0")); c.ellipse(40, 53, 4, 2, hex("#8fd0a0")); c.set(25, 48, hex("#f7a8c4"));
});
decoArt("bench", (c) => {
  poly(c, [[12, 46], [40, 60], [52, 54], [24, 40]], hex("#d4ad86"));
  poly(c, [[12, 46], [12, 34], [24, 28], [24, 40]], hex("#c69a74"));
  for (const [x, y] of [[14, 48], [38, 60], [50, 55]]) c.rect(x, y - 2, 2, 6, hex("#8a6650"));
});
decoArt("statue", (c) => {
  isoBox(c, 32, 62, 18, 12, { left: hex("#c9c3d8"), right: hex("#b0a9c2"), top: hex("#ddd8e8") });
  c.ball(32, 30, 10, hex("#d9d4e6"), hex("#f0edf7"), hex("#b5afc6"));
  c.ball(24, 18, 6, hex("#d9d4e6"), hex("#f0edf7"), hex("#b5afc6"));
  poly(c, [[34, 26], [52, 10], [44, 30]], hex("#c9c3d8"));
});

decoArt("crystal_fountain", (c) => {
  c.ellipse(32, 52, 24, 10, hex("#c9c3d8"));
  c.ellipse(32, 51, 20, 7, hex("#9fe0ea"));
  poly(c, [[32, 8], [24, 36], [32, 46], [40, 36]], hex("#f0d9ff"));
  poly(c, [[32, 8], [40, 36], [32, 46]], hex("#c9a0f0"));
  for (const [x, y] of [[20, 26], [44, 22], [26, 14]]) c.set(x, y, hex("#ffffff"));
});

// ---------------------------------------------------------------- M5: signpost and UI icons
{
  const c = new Canvas(24, 32);
  c.rect(10, 10, 4, 21, hex("#9c7458"));
  poly(c, [[2, 4], [19, 4], [23, 9], [19, 14], [2, 14]], hex("#e7d3a8"));
  c.rect(5, 8, 10, 2, hex("#9c7458"));
  c.outline(OUTLINE);
  save("fx/plot_sign.png", c);
}
{
  const c = new Canvas(16, 16);
  c.ball(8, 8, 6.5, hex("#f4c95d"), hex("#fff1b8"), hex("#d9a93a"));
  c.rect(7, 5, 2, 6, hex("#d9a93a"));
  c.outline(hex("#7a5a12"));
  save("ui/coin.png", c);
}
{
  const c = new Canvas(16, 16);
  for (let i = 0; i < 9; i++) c.rect(3 + i, 12 - i, 2, 2, hex("#c69a74"));
  poly(c, [[8, 2], [14, 8], [12, 10], [6, 4]], hex("#b0a9c2"));
  c.outline(OUTLINE);
  save("ui/build.png", c);
}
