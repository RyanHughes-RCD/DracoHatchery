// Applies the time of day: the CSS sky gradient, twinkling stars behind the islands, the browser's
// status-bar colour, and the world's light (through WorldScene.setLight).
import { hourOf, SKY, skyAt, type SkyLook } from "../core/sky";
import { h } from "./dom";

/** ?hour=19.5 pins the clock for testing; otherwise the phone's clock. */
function currentHour(): number {
  const pinned = new URLSearchParams(location.search).get("hour");
  return pinned !== null && !Number.isNaN(Number(pinned)) ? Number(pinned) : hourOf(new Date());
}

function makeStars(): HTMLElement {
  const layer = h("div", { class: "stars", "aria-hidden": "true" });
  // A fixed pattern, so the stars don't jump around between visits.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < SKY.starCount; i++) {
    const big = rnd() < 0.15;
    const star = h("span", { class: big ? "star big" : "star" });
    star.style.left = `${(rnd() * 100).toFixed(2)}%`;
    star.style.top = `${(rnd() * 100).toFixed(2)}%`;
    star.style.animationDuration = `${(2.5 + rnd() * 4).toFixed(2)}s`;
    star.style.animationDelay = `${(-rnd() * 6).toFixed(2)}s`;
    layer.append(star);
  }
  return layer;
}

export function startSky(setLight: (light: SkyLook["light"]) => void): void {
  const game = document.getElementById("game")!;
  const stars = makeStars();
  game.prepend(stars);
  const theme = document.querySelector('meta[name="theme-color"]');
  const apply = () => {
    const look = skyAt(currentHour());
    game.style.setProperty("--sky-top", look.top);
    game.style.setProperty("--sky-middle", look.middle);
    game.style.setProperty("--sky-bottom", look.bottom);
    stars.style.opacity = look.stars.toFixed(3);
    stars.style.display = look.stars > 0.01 ? "" : "none"; // no twinkling work in daylight
    theme?.setAttribute("content", look.top);
    setLight(look.light);
  };
  apply();
  window.setInterval(apply, SKY.updateSeconds * 1000);
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && apply());
}
