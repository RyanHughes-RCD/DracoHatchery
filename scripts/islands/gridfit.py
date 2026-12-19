"""Irregular iso grid: every 64x32 cell that fits on the plateau mask, best lattice offset."""
import numpy as np
from PIL import Image, ImageDraw
S = [(a, b) for a in (0.12, 0.5, 0.88) for b in (0.12, 0.5, 0.88)]
def cells_at(m, ox, oy, R=24):
    H, W = m.shape; out = []
    for i in range(-R, R):
        for j in range(-R, R):
            tx, ty = ox + (i - j) * 32, oy + (i + j) * 16
            ok = True
            for a, b in S:
                x, y = int(tx + (a - b) * 32), int(ty + (a + b) * 16)
                if not (0 <= x < W and 0 <= y < H and m[y, x]): ok = False; break
            if ok: out.append((i, j))
    return out
def connected(cells):
    s = set(cells); best = []
    seen = set()
    for c in cells:
        if c in seen: continue
        comp, st = [], [c]; seen.add(c)
        while st:
            i, j = st.pop(); comp.append((i, j))
            for n in ((i+1, j), (i-1, j), (i, j+1), (i, j-1)):
                if n in s and n not in seen: seen.add(n); st.append(n)
        if len(comp) > len(best): best = comp
    return best
def fit_cells(m):
    m = np.asarray(m, bool); ys, xs = np.nonzero(m)
    cx, cy = int(xs.mean()), int(ys.mean())
    best = (0, None)
    for dx in range(0, 64, 2):
        for dy in range(0, 32, 2):
            c = connected(cells_at(m, cx + dx, cy + dy))
            if len(c) > best[0]: best = (len(c), (cx + dx, cy + dy, c))
    return best[1]
def draw_cells(size, ox, oy, cells, colour=(255, 255, 230), alpha=110):
    lay = Image.new("RGBA", size); d = ImageDraw.Draw(lay)
    def P(i, j): return (ox + (i - j) * 32, oy + (i + j) * 16)
    edges = set()
    for i, j in cells:
        for e in (((i, j), (i+1, j)), ((i, j), (i, j+1)), ((i+1, j), (i+1, j+1)), ((i, j+1), (i+1, j+1))): edges.add(e)
    for a, b in edges:
        (x0, y0), (x1, y1) = P(*a), P(*b); L = int(abs(x1 - x0))
        for k in range(0, L + 1, 2):
            d.point((round(x0 + (x1 - x0) * k / L), round(y0 + (y1 - y0) * k / L)), fill=colour + (alpha,))
    return lay
