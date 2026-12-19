# DracoHatchery

A cosy mobile web game: breed dragons, send them on expeditions, and grow a hatchery on a chain of floating sky islands.
Built with Phaser 3, Vite and TypeScript. Deployed to GitHub Pages on every push to `main`.

**Play:** https://ryanhughes-rcd.github.io/DracoHatchery/ (on iPhone: Share → Add to Home Screen)

## Develop

```bash
npm install
npm run dev        # local dev server
npm test           # unit tests
npm run build      # production build into dist/
npm run balance    # writes docs/balance-report.md: how long each goal takes with the current data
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
  `assets-source/items/single/<id>.png` if it exists, else their placeholder in `public/art/items/`. `extras/` holds
  spare generated icons for future items.
- **Buildings and decorations** are drawn at the islands' pixel density (shown at 2x): one PNG per building level in
  `assets-source/buildings/art/` (`<id>_<level>.png`, plus `lot.png` and `construction.png`) and one per decoration
  in `assets-source/decorations/` (`<id>.png`). The build scales them 2x and stands each on its 2x2 spot or tile; anything
  without art uses its placeholder in `public/art/`.
- **Islands** live in `assets-source/islands/`: island art in `art/` (drawn at 2x in the game), and `layout.json`
  with where each island sits, the outline of its flat top and which islands neighbour each other. After changing either, run
  `python3 scripts/islands/layout.py` (needs Pillow, numpy and scipy). It fits the tile grid onto each flat top (kept
  a little inside the rim, so buildings and decor don't hang over the edge), lines every
  island up with one shared grid, and draws the grid overlays; commit what it writes. Names, biomes and
  unlock costs are in `src/data/islands.json`.
- **Waterfalls and lava** are animated from the island art itself: `assets-source/islands/flows.json` marks a box
  around each painted waterfall or lava stream, and the build makes a short looping strip of light sliding down it.
- **Eggs** are one 1x PNG per element in `assets-source/eggs/` (`<element>.png`); the build scales them 2x. An element
  without one uses `public/art/fx/egg.png`.
- **HUD icons** are 32 px PNGs in `public/art/ui/` (coin, gold bubble, nest, and the button icons).
- The build stops with a clear message if an element has no sprite, a sprite or recipe names an unknown element, or an item icon points at a missing sheet or cell.

## Refining

Expeditions only bring back raw loot. Refining stations turn it into what the game actually uses:
planks, ingots, cut gems, leather and trinkets pay for buildings and decorations, and cooked dishes are the
only dragon food. Every building level costs refined goods of a rarer tier (level 1 common, 2 uncommon,
3 rare). All six stations are built by the player, who picks where each goes (any open 2x2 patch on an island they own); four of them need an islet unlocked first. Built buildings can be moved from their sheet. The plan, item list, recipes and missing sprites are in `docs/DracoHatchery-Refining-Plan.xlsx`.

## Where things are

| Path | What |
| --- | --- |
| `src/data/balance.json` | Every tunable number (stats, odds, camera, timings, passive gold and gold bubbles) |
| `src/data/element-affinities.json` | How each element biases dragon stats |
| `src/data/items.json` | Every item: raw loot (and the station that refines it), refined goods, and food (nutrition, favourite stat) |
| `src/data/refining.json` | Refining stations (jobs at once, speed per level) and every recipe; recipe tier sets the station level it needs |
| `src/data/expeditions.json` | The five expedition types: encounter text templates and loot tables |
| `src/data/islands.json` | The floating islands: names, biomes, which start unlocked, unlock cost and time |
| `src/data/habitats.json` | Each element's favourite biome, comfort from biomes and loved decorations, and the moods (gold and rest bonuses) it gives |
| `src/data/sounds.json` | Sound hooks: which sound each game moment plays (a file in `public/audio/` or a small synthesised chiptune sound), volumes, optional music track |
| `src/data/tutorial.json` | The first-time tutorial's steps: text, what each points at, and the action that moves it on |
| `src/data/names.json` | Names offered to newly hatched dragons |
| `src/data/buildings.json` | Buildings and refining stations (the island each needs, starting spots, levels, upgrade costs and times, effects), decorations (cost, gold, biomes that love them) |
| `public/art/` | Placeholder art (tiles, trees, decor, item and stat icons). Replace any PNG with real art of the same size |
| `public/icons/` | App icons |
| `src/core/` | Game rules, no Phaser: state, saves, map, stats, RNG, clock |
| `src/game/` | Live store and IndexedDB persistence |
| `src/world/` | Phaser rendering: islands, camera gestures, wandering dragons |
| `src/ui/` | HTML overlay UI |
| `scripts/` | Build-time converters (spreadsheet, sprites) and the placeholder art generator |

Regenerate missing placeholder art with `npm run placeholders` (existing files are kept; `-- --force` redraws all).
