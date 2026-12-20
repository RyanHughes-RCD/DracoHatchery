// Cast shadows for buildings and standing decorations, made from their own silhouettes.
import { PNG } from "pngjs";

// Shadows: the sun is behind the viewer's left shoulder (the art is lit from the top left), so each
// building casts its silhouette down and to the right along the ground. Every opaque pixel is moved
// along the ground's +x direction (2:1) by SHADOW_LENGTH times its height above the lowest pixel of
// its column. The shadow image keeps the art's centre line and top edge (it only grows right, left to
// stay centred, and down), so the game lines up the two images' top centres.
const SHADOW_LENGTH = 0.5;
export function castShadow(img, minX, maxX, minY, maxY, anchor, half, SCALE) {
  const a = (x, y) => img.data[(y * img.width + x) * 4 + 3] > 0;
  const reach = Math.ceil((maxY - minY) * SHADOW_LENGTH);
  const sw = (half + reach) * 2, sh = maxY - minY + 1 + Math.ceil(reach / 2);
  const left = Math.round(half + reach - anchor); // source x -> shadow x offset
  const mask = new Uint8Array(sw * sh);
  for (let x = minX; x <= maxX; x++) {
    let ground = -1;
    for (let y = maxY; y >= minY; y--) if (a(x, y)) { ground = y; break; }
    if (ground < 0) continue;
    for (let y = minY; y <= ground; y++) {
      if (!a(x, y)) continue;
      const h = ground - y;
      const tx = x + left + Math.round(h * SHADOW_LENGTH), ty = ground - minY + Math.round((h * SHADOW_LENGTH) / 2);
      if (tx >= 0 && tx < sw && ty >= 0 && ty < sh) mask[ty * sw + tx] = 1;
    }
  }
  // Close one-pixel pinholes so the shadow reads as one shape.
  const filled = mask.slice();
  for (let y = 1; y < sh - 1; y++)
    for (let x = 1; x < sw - 1; x++)
      if (!mask[y * sw + x] && mask[y * sw + x - 1] + mask[y * sw + x + 1] + mask[(y - 1) * sw + x] + mask[(y + 1) * sw + x] >= 3) filled[y * sw + x] = 1;
  const out = new PNG({ width: sw * SCALE, height: sh * SCALE });
  for (let y = 0; y < sh * SCALE; y++)
    for (let x = 0; x < sw * SCALE; x++) if (filled[Math.floor(y / SCALE) * sw + Math.floor(x / SCALE)]) out.data[(y * sw * SCALE + x) * 4 + 3] = 255;
  return out;
}
