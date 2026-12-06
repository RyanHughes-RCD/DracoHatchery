// Converts assets-source/DracoHatchery.xlsx (Sheet 1) into src/data/generated/elements.json.
// Expected columns: OUTPUT | INPUT 1 | INPUT 2. Base elements use "N/A" for both inputs.
import path from "node:path";
import ExcelJS from "exceljs";
import { SOURCE, GEN_DATA, elementId, fail, writeJson } from "./lib/common.mjs";

const file = path.join(SOURCE, "DracoHatchery.xlsx");
const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(file);
const ws = wb.worksheets[0];
if (!ws) fail(`${file} has no sheets`);

const cell = (row, col) => {
  const v = ws.getRow(row).getCell(col).value;
  if (v == null) return "";
  if (typeof v === "object" && "richText" in v) return v.richText.map((t) => t.text).join("").trim();
  if (typeof v === "object" && "result" in v) return String(v.result ?? "").trim();
  return String(v).trim();
};

const header = [1, 2, 3].map((c) => cell(1, c).toUpperCase());
if (header[0] !== "OUTPUT" || header[1] !== "INPUT 1" || header[2] !== "INPUT 2") {
  fail(`Sheet 1 header should be OUTPUT | INPUT 1 | INPUT 2, found: ${header.join(" | ")}`);
}

const isNone = (s) => s === "" || s.toUpperCase() === "N/A";
const rows = [];
for (let r = 2; r <= ws.rowCount; r++) {
  const name = cell(r, 1);
  if (!name) continue;
  const a = cell(r, 2), b = cell(r, 3);
  if (isNone(a) !== isNone(b)) fail(`Row ${r} (${name}): give both inputs or neither`);
  rows.push({ row: r, name, inputs: isNone(a) ? null : [a, b] });
}

const byId = new Map();
for (const r of rows) {
  const id = elementId(r.name);
  if (byId.has(id)) fail(`Row ${r.row}: duplicate element "${r.name}"`);
  byId.set(id, r);
}

const pairs = new Map();
const elements = rows.map((r, order) => {
  let parents = null;
  if (r.inputs) {
    parents = r.inputs.map((n) => {
      const id = elementId(n);
      if (!byId.has(id)) fail(`Row ${r.row} (${r.name}): unknown input element "${n}"`);
      return id;
    });
    if (parents[0] === parents[1]) fail(`Row ${r.row} (${r.name}): both inputs are the same element`);
    const key = [...parents].sort().join("+");
    if (pairs.has(key)) fail(`Row ${r.row} (${r.name}): ${r.inputs.join(" + ")} already makes ${pairs.get(key)}`);
    pairs.set(key, r.name);
  }
  return { id: elementId(r.name), name: r.name, order, base: !parents, parents };
});

// Tier = number of combination steps from base elements. Also catches recipe cycles.
const tier = new Map();
const visiting = new Set();
const ids = new Map(elements.map((e) => [e.id, e]));
function tierOf(id) {
  if (tier.has(id)) return tier.get(id);
  if (visiting.has(id)) fail(`Recipe cycle involving "${ids.get(id).name}"`);
  visiting.add(id);
  const e = ids.get(id);
  const t = e.parents ? 1 + Math.max(...e.parents.map(tierOf)) : 0;
  visiting.delete(id);
  tier.set(id, t);
  return t;
}
for (const e of elements) e.tier = tierOf(e.id);

writeJson(path.join(GEN_DATA, "elements.json"), elements);
console.log(`[build] elements.json: ${elements.length} elements (${elements.filter((e) => e.base).length} base, ${pairs.size} recipes)`);
