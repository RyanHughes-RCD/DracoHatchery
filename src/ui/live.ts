// Sheets that stay live: countdowns and progress bars tick in place without rebuilding buttons.
import type { Store } from "../game/store";
import { h, openSheet } from "./dom";

export function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return hh ? `${hh}:${p(mm)}:${p(ss)}` : `${mm}:${p(ss)}`;
}

export function clockTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export type Draw = (content: HTMLElement, close: () => void, redraw: () => void) => void;

/**
 * A sheet that rebuilds only when `signature()` changes (or on redraw()), and otherwise just
 * refreshes countdowns and progress bars in place, so buttons never vanish under a finger.
 */
export function liveSheet(store: Store, title: string, signature: () => string, render: Draw, onClose?: () => void): () => void {
  const content = h("div", { class: "stack" });
  let stop = () => {};
  let last = "";
  const close = openSheet(title, [content], () => stop());
  const draw = () => {
    const scroller = content.closest(".body");
    const keep = scroller?.scrollTop ?? 0;
    last = signature();
    render(content, close, draw);
    if (scroller) scroller.scrollTop = keep;
    refreshTimers(content, store.now());
  };
  const unTick = store.onTick(() => (signature() !== last ? draw() : refreshTimers(content, store.now())));
  const unSub = store.subscribe(draw);
  stop = () => (unTick(), unSub(), onClose?.());
  draw();
  return close;
}

/** <span data-until=ts> shows a countdown; <span class=fill data-from data-to> shows progress. */
export function refreshTimers(root: HTMLElement, now: number): void {
  root.querySelectorAll<HTMLElement>("[data-until]").forEach((el) => (el.textContent = formatCountdown(Number(el.dataset.until) - now)));
  root.querySelectorAll<HTMLElement>("[data-from]").forEach((el) => {
    const from = Number(el.dataset.from), to = Number(el.dataset.to);
    el.style.width = `${Math.min(100, Math.max(0, ((now - from) / (to - from)) * 100)).toFixed(1)}%`;
  });
}

export const until = (ts: number) => h("span", { "data-until": ts }, "");
