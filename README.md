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
- **Trees** come from the sheets in `assets-source/trees/`. `manifest.json` there lists the forest trees (with how common
  each is) and the trees sold as decorations. Each tree is cropped automatically and stands on the base of its trunk.
- The build stops with a clear message if an element has no sprite, a sprite or recipe names an unknown element, or an item icon points at a missing sheet or cell.

## Refining

Expeditions only bring back raw loot. Refining stations turn it into what the game actually uses:
planks, ingots, cut gems, leather and trinkets pay for buildings and decorations, and cooked dishes are the
only dragon food. Every building level costs refined goods of a rarer tier (level 1 common, 2 uncommon,
3 rare). All six stations are built by the player; four of their lots are out in the forest and appear once
that plot is cleared. The plan, item list, recipes and missing sprites are in `docs/DracoHatchery-Refining-Plan.xlsx`.

## Where things are

| Path | What |
| --- | --- |
| `src/data/balance.json` | Every tunable number (stats, odds, map, camera, timings) |
| `src/data/element-affinities.json` | How each element biases dragon stats |
| `src/data/items.json` | Every item: raw loot (and the station that refines it), refined goods, and food (nutrition, favourite stat) |
| `src/data/refining.json` | Refining stations (jobs at once, speed per level) and every recipe; recipe tier sets the station level it needs |
| `src/data/expeditions.json` | The five expedition types: encounter text templates and loot tables |
| `src/data/names.json` | Names offered to newly hatched dragons |
| `src/data/buildings.json` | Buildings and refining stations (lots, levels, upgrade costs and times, effects), forest plot clearing, decorations |
| `public/art/` | Placeholder art (tiles, trees, decor, item and stat icons). Replace any PNG with real art of the same size |
| `public/icons/` | App icons |
| `src/core/` | Game rules, no Phaser: state, saves, map, stats, RNG, clock |
| `src/game/` | Live store and IndexedDB persistence |
| `src/world/` | Phaser rendering: isometric map, camera gestures, wandering dragons |
| `src/ui/` | HTML overlay UI |
| `scripts/` | Build-time converters (spreadsheet, sprites) and the placeholder art generator |

Regenerate missing placeholder art with `npm run placeholders` (existing files are kept; `-- --force` redraws all).
