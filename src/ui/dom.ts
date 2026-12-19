// Minimal DOM helpers for the HTML UI layer.
import { sfx } from "../game/sound";

type Attrs = Record<string, string | number | boolean | ((e: Event) => void) | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === "function") el.addEventListener(k.replace(/^on/, "").toLowerCase(), v);
    else if (k === "class") el.className = String(v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c != null && c !== false) el.append(c);
  return el;
}

let toastTimer: number | undefined;
export function toast(message: string, kind: "info" | "error" = "info", ms = 2600): void {
  if (kind === "error") sfx("error");
  document.querySelector(".toast")?.remove();
  const el = h("div", { class: `toast ${kind === "error" ? "error" : ""}`, role: "status" }, message);
  document.getElementById("ui")!.append(el);
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.remove(), ms);
}

/** A bottom sheet. Tapping the backdrop or the close button dismisses it. */
export function openSheet(title: string, body: HTMLElement[], onClose?: () => void): () => void {
  sfx("open");
  const close = () => {
    backdrop.remove();
    onClose?.();
  };
  const backdrop: HTMLDivElement = h(
    "div",
    { class: "backdrop", onclick: (e: Event) => e.target === backdrop && close() },
    h(
      "section",
      { class: "sheet", role: "dialog", "aria-label": title },
      h("header", {}, h("h2", {}, title), h("button", { class: "icon-btn", "aria-label": "Close", onclick: close }, "×")),
      h("div", { class: "body" }, ...body),
    ),
  );
  document.getElementById("ui")!.append(backdrop);
  return close;
}

/** In-game yes/no confirmation. */
export function confirmSheet(title: string, message: string, yesLabel: string, danger = false): Promise<boolean> {
  return new Promise((resolve) => {
    let answered = false;
    const close = openSheet(
      title,
      [
        h("p", {}, message),
        h(
          "div",
          { class: "row" },
          h("button", { class: `btn ${danger ? "danger" : ""}`, onclick: () => ((answered = true), close(), resolve(true)) }, yesLabel),
          h("button", { class: "btn secondary", onclick: () => close() }, "Cancel"),
        ),
      ],
      () => !answered && resolve(false),
    );
  });
}

/** Calls `fn` after the element is held for `ms`. Returns true from the guard while a long press fired. */
export function onLongPress(el: HTMLElement, ms: number, fn: () => void): () => boolean {
  let timer: number | undefined;
  let fired = false;
  const cancel = () => window.clearTimeout(timer);
  el.addEventListener("pointerdown", () => {
    fired = false;
    timer = window.setTimeout(() => {
      fired = true;
      fn();
    }, ms);
  });
  for (const ev of ["pointerup", "pointerleave", "pointercancel"]) el.addEventListener(ev, cancel);
  el.addEventListener("contextmenu", (e) => e.preventDefault());
  return () => fired;
}
