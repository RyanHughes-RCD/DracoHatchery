"""Island layout tool (run by hand after changing assets-source/islands/layout.json or island art).

    python3 scripts/islands/layout.py

Fits a grid of 64x32 tiles onto each island's flat top, nudges each island so every grid lines up
with one shared tile grid, and draws the rope bridges and the dotted grid overlays. Writes
assets-source/islands/geometry.json, assets-source/islands/bridges/*.png and
assets-source/islands/grids/*.png, which npm run data then copies into the game.
Needs Pillow, numpy and scipy. Slow (a minute or so per island art); fits are cached per art.
"""
import json, math, os, sys
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(__file__))
import numpy as np
from scipy import ndimage
import gridfit

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC = os.path.join(ROOT, "assets-source", "islands")
L = json.load(open(os.path.join(SRC, "layout.json")))
CACHE = os.path.join(SRC, ".fits-cache.json")
cache = json.load(open(CACHE)) if os.path.exists(CACHE) else {}
# Keep the grid this far (world px, an ellipse rx x ry) inside the plateau's rim, so building slabs and
# decorations, which are drawn a little wider than their tiles, stay on the island.
RIM = (16, 8)

def art(name, flip):
    im = Image.open(os.path.join(SRC, "art", name + ".png")).convert("RGBA")
    im = im.resize((im.width * 2, im.height * 2), Image.NEAREST)
    return im.transpose(Image.FLIP_LEFT_RIGHT) if flip else im

def poly2x(name, w2, flip):
    p = L["plateaus"][name]
    pts = [(x * 2, y * 2) for x, y in p["poly"]]
    holes = [(cx * 2, cy * 2, rx * 2, ry * 2) for cx, cy, rx, ry in p["holes"]]
    if flip:
        pts = [(w2 - x, y) for x, y in pts]
        holes = [(w2 - cx, cy, rx, ry) for cx, cy, rx, ry in holes]
    return pts, holes

def fit(name, flip):
    key = f"{name}:{int(flip)}:{RIM[0]}x{RIM[1]}"
    if key not in cache:
        im = art(name, flip); pts, holes = poly2x(name, im.width, flip)
        m = Image.new("L", im.size, 0); d = ImageDraw.Draw(m); d.polygon(pts, fill=255)
        for cx, cy, rx, ry in holes: d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=0)
        rx, ry = RIM
        yy, xx = np.mgrid[-ry:ry + 1, -rx:rx + 1]
        mask = ndimage.binary_erosion(np.array(m) > 0, structure=(xx / rx) ** 2 + (yy / ry) ** 2 <= 1)
        ox, oy, cells = gridfit.fit_cells(mask)
        cache[key] = [ox, oy, cells]; json.dump(cache, open(CACHE, "w"))
        print(f"fitted {key}: {len(cells)} tiles", flush=True)
    return cache[key]

out_islands = {}
taken = {}
for isl in L["islands"]:
    iid, name, flip = isl["id"], isl["art"], isl.get("flip", False)
    im = art(name, flip)
    ox, oy, cells = fit(name, flip)
    A, B = (isl["pos"][0] + ox) / 32, (isl["pos"][1] + oy) / 16
    a, b = round(A), round(B)
    if (a + b) % 2: b += 1 if B > b else -1
    gx, gy = (a + b) // 2, (b - a) // 2
    x, y = a * 32 - ox, b * 16 - oy
    glob = [[i + gx, j + gy] for i, j in cells]
    for c in glob:
        k = tuple(c)
        if k in taken: sys.exit(f"{iid} and {taken[k]} both have tile {k}; move them apart in layout.json")
        taken[k] = iid
    ci = round(sum(c[0] for c in glob) / len(glob)); cj = round(sum(c[1] for c in glob) / len(glob))
    pts, _ = poly2x(name, im.width, flip)
    poly = [(x + px, y + py) for px, py in pts]
    cx = sum(p[0] for p in poly) / len(poly); cy = sum(p[1] for p in poly) / len(poly)
    out_islands[iid] = {"art": name, "flip": flip, "x": x, "y": y, "w": im.width, "h": im.height,
                        "anchor": [ci, cj], "centre": [round(cx), round(cy)], "tiles": glob, "_poly": poly}
    # dotted grid overlay, same size and place as the island art
    os.makedirs(os.path.join(SRC, "grids"), exist_ok=True)
    gridfit.draw_cells(im.size, ox, oy, [tuple(c) for c in cells], (255, 255, 230), 120).save(os.path.join(SRC, "grids", iid + ".png"))

def rim(iid, toward):
    I = out_islands[iid]; p = I["_poly"]; c = I["centre"]
    dx, dy = toward[0] - c[0], toward[1] - c[1]; best = None
    for (x0, y0), (x1, y1) in zip(p, p[1:] + p[:1]):
        ex, ey = x1 - x0, y1 - y0; den = dx * ey - dy * ex
        if abs(den) < 1e-9: continue
        t = ((x0 - c[0]) * ey - (y0 - c[1]) * ex) / den; s = ((x0 - c[0]) * dy - (y0 - c[1]) * dx) / den
        if t > 0 and 0 <= s <= 1 and (best is None or t < best): best = t
    Ln = math.hypot(dx, dy); t = best - 14 / Ln
    return c[0] + dx * t, c[1] + dy * t

def bridge(a, b):
    """Rope bridge from a to b (world px), drawn on its own canvas. Returns (image, left, top)."""
    pad = 40
    x0, y0 = min(a[0], b[0]) - pad, min(a[1], b[1]) - pad
    W, H = int(abs(b[0] - a[0]) + 2 * pad), int(abs(b[1] - a[1]) + 2 * pad)
    img = Image.new("RGBA", (W, H)); d = ImageDraw.Draw(img)
    a = (a[0] - x0, a[1] - y0); b = (b[0] - x0, b[1] - y0)
    Ln = math.hypot(b[0] - a[0], b[1] - a[1]); n = max(2, int(Ln / 8))
    dx, dy = (b[0] - a[0]) / Ln, (b[1] - a[1]) / Ln; px_, py_ = -dy, dx; half = 17; sag = min(22, Ln * 0.1)
    def pt(t, off): return (a[0] + (b[0] - a[0]) * t + px_ * off, a[1] + (b[1] - a[1]) * t + py_ * off * 0.5 + sag * math.sin(math.pi * t))
    rail = lambda off, lift: [(x, y - lift) for x, y in (pt(i / 40, off) for i in range(41))]
    d.line(rail(-half, 18), fill=(70, 50, 34, 255), width=3)
    for i in range(n + 1):
        p0, p1 = pt(i / n, -half), pt(i / n, half)
        d.line([p0, p1], fill=(40, 26, 18, 255), width=9)
        d.line([p0, p1], fill=(150, 104, 62, 255) if i % 2 else (130, 88, 52, 255), width=6)
    for i in range(0, n + 1, 5):
        for off in (-half, half):
            x, y = pt(i / n, off); d.line([(x, y), (x, y - 18)], fill=(90, 66, 44, 255), width=2)
    d.line(rail(half, 18), fill=(110, 80, 50, 255), width=3)
    for t in (0, 1):
        for off in (-half, half):
            x, y = pt(t, off); d.rectangle([x - 4, y - 24, x + 4, y + 3], fill=(90, 60, 36, 255), outline=(30, 20, 14, 255))
    bb = img.getbbox(); img = img.crop(bb)
    return img, int(x0 + bb[0]), int(y0 + bb[1])

os.makedirs(os.path.join(SRC, "bridges"), exist_ok=True)
bridges = []
for a_, b_ in L["links"]:
    ca, cb = out_islands[a_]["centre"], out_islands[b_]["centre"]
    img, bx, by = bridge(rim(a_, cb), rim(b_, ca))
    f = f"{a_}__{b_}"
    img.save(os.path.join(SRC, "bridges", f + ".png"))
    bridges.append({"a": a_, "b": b_, "file": f, "x": bx, "y": by})

for I in out_islands.values(): del I["_poly"]
json.dump({"_readme": "Written by scripts/islands/layout.py. Do not edit by hand.", "islands": out_islands, "bridges": bridges},
          open(os.path.join(SRC, "geometry.json"), "w"), separators=(",", ":"))
print("islands:", {k: len(v["tiles"]) for k, v in out_islands.items()})
