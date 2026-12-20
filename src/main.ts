import "@fontsource/nunito/600.css";
import "@fontsource/nunito/700.css";
import "@fontsource/nunito/800.css";
import "./ui/styles.css";
import Phaser from "phaser";
import { registerSW } from "virtual:pwa-register";
import { Store } from "./game/store";
import { Hud, debugEnabled } from "./ui/hud";
import { beginBuildingPlacement, openBuilding, openDecoration, openIsland } from "./ui/build";
import { openStation } from "./ui/refine";
import { isStation } from "./core/refining";
import { levelOf } from "./core/buildings";
import { h, toast } from "./ui/dom";
import { WorldScene } from "./world/WorldScene";
import { Tutorial } from "./ui/tutorial";
import { startSky } from "./ui/sky";
import { sfx, sound } from "./game/sound";

blockBrowserGestures();
sound.install();
// Every button taps softly; bigger moments add their own sound on top.
document.addEventListener("click", (e) => {
  const b = (e.target as Element | null)?.closest?.("button");
  if (b && !b.disabled) sfx("tap");
}, { capture: true });

const { store, loadError } = await Store.load();
store.onEvent((e) => {
  if (e.type === "fed") sfx("feed");
  else if (e.type === "hatched") sfx("hatch");
  else if (e.type === "built") sfx("built");
  else if (e.type === "refined") sfx("refine");
});
let world: WorldScene;
const hud = new Hud(
  store,
  () => world.select(null),
  (id) => world.focusDragon(id),
  () => world,
);
world = new WorldScene(store, {
  onSelect: (id) => hud.showDragon(id),
  onBuildingHold: (id) => beginBuildingPlacement(store, world, id, "move"),
  onBuilding: (id) => (isStation(id) && levelOf(store.state, id) > 0 ? openStation(store, world, id) : openBuilding(store, world, id)),
  onDecoration: (id) => openDecoration(store, world, id),
  onIsland: (id) => openIsland(store, id),
});

const dpr = Math.min(window.devicePixelRatio || 1, 3);
const size = () => ({ w: Math.round(window.innerWidth * dpr), h: Math.round(window.innerHeight * dpr) });
new Tutorial(store, () => world);

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: "game",
  transparent: true, // the sky is a CSS gradient behind the canvas
  pixelArt: true,
  roundPixels: true,
  banner: false,
  disableContextMenu: true,
  // Render at the phone's real pixel resolution so art pixels map to whole screen pixels.
  scale: { mode: Phaser.Scale.NONE, width: size().w, height: size().h, zoom: 1 / dpr },
  input: { activePointers: 3 },
  scene: [world],
});
game.registry.set("dpr", dpr);
startSky((light) => world.setLight(light));
window.addEventListener("resize", () => {
  const s = size();
  game.scale.resize(s.w, s.h);
  game.scale.setZoom(1 / dpr);
});

// Save whenever the app goes to the background (iOS may kill it without warning after that).
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") void store.saveNow();
  else {
    // Time in the background counts like the app being closed (capped by the Storehouse).
    const earned = store.resume();
    if (earned >= 1) toast(`+${Math.floor(earned)} gold while you were away`);
  }
});

// Timers are all wall-clock based; this only refreshes what's on screen.
window.setInterval(() => store.tick(), 1000);
window.addEventListener("pagehide", () => void store.saveNow());

// With ?debug=1, expose the game for testing from the browser console.
if (debugEnabled()) Object.assign(window, { draco: { store, world, game } });

if (loadError) toast(`Couldn't load your save: ${loadError}`, "error", 8000);
else if (store.offlineGold >= 1) toast(`+${Math.floor(store.offlineGold)} gold while you were away`);

// Updates: check whenever the app comes back to the front (an installed iPhone app can stay open
// for days) and every half hour. One that turns up right after launch is applied at once, since
// nothing is lost yet; later ones wait for a tap so they never interrupt play.
const launchedAt = Date.now();
const updateSW = registerSW({
  onNeedRefresh() {
    if (Date.now() - launchedAt < 8000) {
      void store.saveNow().then(() => updateSW(true));
      return;
    }
    if (document.querySelector(".update-pill")) return;
    const pill = h(
      "button",
      {
        class: "pill update-pill",
        onclick: async () => {
          await store.saveNow();
          await updateSW(true);
        },
      },
      "Update ready · tap to reload",
    );
    document.getElementById("ui")!.append(pill);
  },
  onOfflineReady() {
    toast("Ready to play offline");
  },
  onRegisteredSW(_url, reg) {
    if (!reg) return;
    const check = () => void reg.update().catch(() => {});
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && check());
    window.setInterval(check, 30 * 60_000);
  },
});

/** Stop Safari's page zoom, double-tap zoom, pull-to-refresh and rubber-banding inside the game. */
function blockBrowserGestures(): void {
  for (const ev of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(ev, (e) => e.preventDefault());
  document.addEventListener("dblclick", (e) => e.preventDefault(), { passive: false });
  document.addEventListener(
    "touchmove",
    (e) => {
      const scroller = (e.target as Element | null)?.closest?.(".body, textarea, input, .reveal-inner");
      if (!scroller) e.preventDefault();
    },
    { passive: false },
  );
}
