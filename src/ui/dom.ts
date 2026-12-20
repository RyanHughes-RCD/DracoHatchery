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

// Back navigation: a sheet that opens another in its place (navigate) leaves a way back to itself.
const backStack: (() => void)[] = [];
let nextHasBack = false;
let keepBackStack = false;

/**
 * Closes the current sheet and runs `next` (which usually opens another sheet). The sheet that
 * opens gets a back button that runs `reopen` to bring the first one back.
 */
export function navigate(close: () => void, reopen: () => void, next: () => void): void {
  backStack.push(reopen);
  keepBackStack = true;
  close();
  keepBackStack = false;
  nextHasBack = true;
  try {
    next();
  } finally {
    nextHasBack = false;
  }
}

function backButton(onclick: () => void): HTMLButtonElement {
  const btn = h("button", { class: "icon-btn back-btn", "aria-label": "Back", onclick });
  btn.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M15 4 7 12l8 8" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  return btn;
}

/** A bottom sheet. Tapping the backdrop or the close button dismisses it. */
/** Closes a sheet. Its back() goes back to the menu it was opened from, or just closes it. */
export type CloseSheet = (() => void) & { back: () => void };

export function openSheet(title: string, body: HTMLElement[], onClose?: () => void): CloseSheet {
  sfx("open");
  const hasBack = nextHasBack && backStack.length > 0;
  nextHasBack = false;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    backdrop.remove();
    onClose?.();
    // Leaving a chain of menus any way but "back" forgets the way back.
    if (hasBack && !keepBackStack) backStack.length = 0;
  };
  const back = () => {
    keepBackStack = true;
    close();
    keepBackStack = false;
    const reopen = backStack.pop();
    nextHasBack = backStack.length > 0;
    try {
      reopen?.();
    } finally {
      nextHasBack = false;
    }
  };
  const backdrop: HTMLDivElement = h(
    "div",
    { class: "backdrop", onclick: (e: Event) => e.target === backdrop && close() },
    h(
      "section",
      { class: "sheet", role: "dialog", "aria-label": title },
      h(
        "header",
        {},
        hasBack ? backButton(back) : null,
        h("h2", {}, title),
        h("button", { class: "icon-btn", "aria-label": "Close", onclick: close }, "×"),
      ),
      h("div", { class: "body" }, ...body),
    ),
  );
  document.getElementById("ui")!.append(backdrop);
  return Object.assign(close, { back: hasBack ? back : close });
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
