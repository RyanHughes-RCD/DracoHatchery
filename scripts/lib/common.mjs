// Shared helpers for the build scripts.
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import { PNG } from "pngjs";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const SOURCE = path.join(ROOT, "assets-source");
export const GEN_DATA = path.join(ROOT, "src", "data", "generated");
export const GEN_PUBLIC = path.join(ROOT, "public", "generated");

/** "Frostfire" -> "frostfire", "Spirit Wood" -> "spirit_wood" */
export function elementId(name) {
  return String(name).trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

export function fail(msg) {
  console.error(`\n[build] ERROR: ${msg}\n`);
  process.exit(1);
}

export function readPng(file) {
  return PNG.sync.read(fs.readFileSync(file));
}

export function writePng(file, png) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, PNG.sync.write(png));
}

export function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
}
