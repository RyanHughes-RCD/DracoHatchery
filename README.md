# DracoHatchery

A cosy mobile web game: breed dragons, send them on expeditions, and grow a hatchery in an isometric forest.
Built with Phaser 3, Vite and TypeScript. Deployed to GitHub Pages on every push to `main`.

**Play:** https://ryanhughes-rcd.github.io/DracoHatchery/ (on iPhone: Share → Add to Home Screen)

## Develop

```bash
npm install
npm run dev        # local dev server
npm test           # unit tests
npm run build      # production build into dist/
```

Long-press the gold counter (or add `?debug=1` and use Menu → Debug tools) for the debug panel: skip time, add gold and food, reset the save.

## Adding elements and dragon art

- **Elements and recipes** live in `assets-source/DracoHatchery.xlsx`, Sheet 1: `OUTPUT | INPUT 1 | INPUT 2`
  (base elements use `N/A`). The build converts it to JSON; the game never reads Excel directly.
- **Dragon sprites** are 64×64 pixel art in `assets-source/sprites/`.
  - Sheets: list each sheet and its cells' element names in `manifest.json`.
  - Single sprites: drop `assets-source/sprites/single/<element>.png` (e.g. `frostfire.png`).
  - If a sprite faces right, add it to `facingOverrides` in `manifest.json`.
- **Item icons** come from one sheet per expedition type in `assets-source/items/` (8×8 grids of 24 or 32 px cells).
  `manifest.json` there maps each item id to `[sheet, cell]` (cells count row by row from 0). Items not mapped use
  their placeholder in `public/art/items/`.
- The build stops with a clear message if an element has no sprite, a sprite or recipe names an unknown element, or an item icon points at a missing sheet or cell.

## Where things are

| Path | What |
| --- | --- |
| `src/data/balance.json` | Every tunable number (stats, odds, map, camera, timings) |
| `src/data/element-affinities.json` | How each element biases dragon stats |
| `src/data/items.json` | Every item: food (nutrition, favourite stat), materials, ores, gems, wood, resin |
| `src/data/expeditions.json` | The five expedition types: encounter text templates and loot tables |
| `src/data/names.json` | Names offered to newly hatched dragons |
| `src/data/buildings.json` | Buildings (lots, levels, upgrade costs and times, effects), forest plot clearing, decorations |
| `public/art/` | Placeholder art (tiles, trees, decor, item and stat icons). Replace any PNG with real art of the same size |
| `public/icons/` | App icons |
| `src/core/` | Game rules, no Phaser: state, saves, map, stats, RNG, clock |
| `src/game/` | Live store and IndexedDB persistence |
| `src/world/` | Phaser rendering: isometric map, camera gestures, wandering dragons |
| `src/ui/` | HTML overlay UI |
| `scripts/` | Build-time converters (spreadsheet, sprites) and the placeholder art generator |

Regenerate missing placeholder art with `npm run placeholders` (existing files are kept; `-- --force` redraws all).
