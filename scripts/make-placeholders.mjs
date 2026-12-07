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

const itemsDoc = JSON.parse(fs.readFileSync(path.join(ROOT, "src", "data", "items.json"), "utf8"));
for (const it of itemsDoc.items) {
  if (!icons[it.placeholder?.shape]) throw new Error(`No placeholder shape "${it.placeholder?.shape}" for item ${it.id}`);
  icon(`items/${it.id}.png`, it.placeholder.shape, it.placeholder.colors);
}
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

// ---------------------------------------------------------------- hatchery: nest and egg
{
  // Woven nest, seen from the isometric angle (anchor: bottom centre).
  const c = new Canvas(56, 26);
  c.ellipse(28, 15, 27, 10, hex("#b88d6a"));
  c.ellipse(28, 13, 21, 6, hex("#8a6650"));
  seed = 4242;
  for (let i = 0; i < 70; i++) {
    const a = rand() * Math.PI * 2, r = 0.78 + rand() * 0.2;
    const x = Math.round(28 + Math.cos(a) * 26 * r), y = Math.round(15 + Math.sin(a) * 9 * r);
    c.set(x, y, rand() < 0.5 ? hex("#d4ad86") : hex("#9c7458"));
    c.set(x + 1, y, hex("#d4ad86"));
  }
  c.outline(hex("#5a4234"));
  save("fx/nest.png", c);
}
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
