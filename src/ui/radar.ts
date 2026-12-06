// Pentagon radar chart of a dragon's five stats, drawn as SVG.
import type { StatName, Stats } from "../core/data";

const NS = "http://www.w3.org/2000/svg";

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

export function radarScale(stats: Stats, minScale: number, step: number): number {
  const top = Math.max(...Object.values(stats));
  return Math.max(minScale, Math.ceil(top / step) * step);
}

/** stats: values to plot; names: the five stats in clockwise order from the top. */
export function radarChart(stats: Stats, names: StatName[], scale: number, iconUrl: (s: StatName) => string): SVGSVGElement {
  const W = 300, H = 270, cx = W / 2, cy = 142, R = 92;
  const root = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "radar", role: "img" });
  root.setAttribute("aria-label", names.map((n) => `${n} ${stats[n]}`).join(", "));
  const angle = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / names.length;
  const point = (i: number, r: number) => [cx + Math.cos(angle(i)) * r, cy + Math.sin(angle(i)) * r];
  const poly = (r: (i: number) => number) => names.map((_, i) => point(i, r(i)).map((v) => v.toFixed(1)).join(",")).join(" ");

  // Grid rings at 25%, 50%, 75%, 100%, and spokes.
  for (const f of [0.25, 0.5, 0.75, 1]) {
    root.append(svg("polygon", { points: poly(() => R * f), class: f === 1 ? "radar-ring outer" : "radar-ring" }));
  }
  names.forEach((_, i) => {
    const [x, y] = point(i, R);
    root.append(svg("line", { x1: cx, y1: cy, x2: x.toFixed(1), y2: y.toFixed(1), class: "radar-spoke" }));
  });
  // Scale label on the top spoke.
  const lbl = svg("text", { x: cx + 6, y: cy - R + 12, class: "radar-scale" });
  lbl.textContent = String(scale);
  root.append(lbl);

  // The dragon's shape.
  const shape = (i: number) => Math.max(0.04, Math.min(1, stats[names[i]] / scale)) * R;
  root.append(svg("polygon", { points: poly(shape), class: "radar-shape" }));
  names.forEach((_, i) => {
    const [x, y] = point(i, shape(i));
    root.append(svg("rect", { x: (x - 3).toFixed(1), y: (y - 3).toFixed(1), width: 6, height: 6, class: "radar-dot" }));
  });

  // Labels: icon and value outside each corner.
  names.forEach((n, i) => {
    const [x, y] = point(i, R + 30);
    const g = svg("g", {});
    const img = svg("image", { href: iconUrl(n), x: (x - 26).toFixed(1), y: (y - 12).toFixed(1), width: 24, height: 24, class: "pixel" });
    const t = svg("text", { x: (x + 2).toFixed(1), y: (y + 7).toFixed(1), class: "radar-value" });
    t.textContent = String(stats[n]);
    g.append(img, t);
    root.append(g);
  });
  return root;
}
