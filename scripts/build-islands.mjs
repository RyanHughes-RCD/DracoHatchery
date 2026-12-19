// Copies the floating-island art (assets-source/islands/) into public/generated/islands/ and writes
// src/data/generated/islands.json with each island's place, tiles and bridges. The geometry comes from
// assets-source/islands/geometry.json, made by scripts/islands/layout.py; names, costs and unlock
// times are in src/data/islands.json.
import fs from "node:fs";
import path from "node:path";
import { ROOT, SOURCE, GEN_DATA, GEN_PUBLIC, fail, writeJson } from "./lib/common.mjs";

const dir = path.join(SOURCE, "islands");
const geo = JSON.parse(fs.readFileSync(path.join(dir, "geometry.json"), "utf8"));
const defs = JSON.parse(fs.readFileSync(path.join(ROOT, "src", "data", "islands.json"), "utf8")).islands;
for (const id of Object.keys(defs)) if (!geo.islands[id]) fail(`islands.json names "${id}", which has no layout. Add it to assets-source/islands/layout.json and run scripts/islands/layout.py`);
for (const id of Object.keys(geo.islands)) if (!defs[id]) fail(`Island "${id}" is laid out but missing from src/data/islands.json`);

const out = path.join(GEN_PUBLIC, "islands");
fs.rmSync(out, { recursive: true, force: true });
const copy = (from, to) => {
  if (!fs.existsSync(from)) fail(`${path.relative(ROOT, from)} is missing`);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
};
const arts = new Set(Object.values(geo.islands).map((i) => i.art));
for (const a of [...arts, "cloud"]) copy(path.join(dir, "art", `${a}.png`), path.join(out, `${a}.png`));
for (const id of Object.keys(geo.islands)) copy(path.join(dir, "grids", `${id}.png`), path.join(out, `grid_${id}.png`));
for (const b of geo.bridges) copy(path.join(dir, "bridges", `${b.file}.png`), path.join(out, `bridge_${b.file}.png`));

writeJson(path.join(GEN_DATA, "islands.json"), { islands: geo.islands, bridges: geo.bridges, arts: [...arts] });
console.log(`[build] islands: ${Object.keys(geo.islands).length} islands, ${geo.bridges.length} bridges`);
