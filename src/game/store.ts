// Holds the live game state, the clock and lookups, and autosaves after every change.
import { completeBuilds, type Build } from "../core/buildings";
import { completeRefining, type RefineJob } from "../core/refining";
import { GameClock } from "../core/clock";
import { collectGold, goldAt, pendingAt, settleGold, settleOffline } from "../core/economy";
import { DATA } from "../core/data";
import { Elements } from "../core/elements";
import { migrate } from "../core/save";
import { newGame, type GameState } from "../core/state";
import { backupUnreadable, readSave, writeSave, deleteSave } from "./storage";

type Listener = (state: GameState) => void;

/** One-off happenings the world or UI may want to animate. */
/** Player actions the tutorial waits for. */
export type PlayerAction = "dragonSelected" | "fed" | "expeditionSent" | "bred" | "goldCollected" | "buildMenu";
export type GameEvent =
  | { type: "action"; action: PlayerAction }
  | { type: "fed" | "hatched"; dragonId: number } | { type: "built"; build: Build } | { type: "refined"; job: RefineJob };
type EventListener = (e: GameEvent) => void;

export class Store {
  readonly data = DATA;
  readonly elements = new Elements(DATA);
  readonly clock: GameClock;
  private listeners = new Set<Listener>();
  private eventListeners = new Set<EventListener>();
  private tickListeners = new Set<() => void>();
  private saveTimer: number | undefined;
  private saving: Promise<void> = Promise.resolve();

  /** Gold banked when the app last opened after being closed, for a "while you were away" note. */
  offlineGold = 0;

  private constructor(public state: GameState) {
    this.clock = new GameClock(state.clockOffsetMs);
    this.offlineGold = settleOffline(state, this.now(), DATA.balance);
    completeBuilds(state, this.now());
    completeRefining(state, this.now());
  }

  static async load(): Promise<{ store: Store; loadError?: string }> {
    const raw = await readSave();
    if (raw) {
      try {
        return { store: new Store(migrate(raw)) };
      } catch (e) {
        // Keep the unreadable save out of the way rather than silently overwriting it.
        await backupUnreadable(raw);
        const store = new Store(newGame(DATA, Date.now()));
        return { store, loadError: (e as Error).message };
      }
    }
    const store = new Store(newGame(DATA, Date.now()));
    void store.saveNow();
    return { store };
  }

  now(): number {
    return this.clock.now();
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Called every second (and on demand) so timers and countdowns can refresh. */
  onTick(fn: () => void): () => void {
    this.tickListeners.add(fn);
    return () => this.tickListeners.delete(fn);
  }

  tick(): void {
    this.processTimers();
    for (const fn of [...this.tickListeners]) fn();
  }

  /** Finish builds and refining jobs whose time is up. */
  private processTimers(): void {
    const now = this.now();
    if (!this.state.builds.some((b) => b.doneAt <= now) && !this.state.refining.some((j) => j.doneAt <= now)) return;
    let done: Build[] = [];
    let refined: RefineJob[] = [];
    this.update((s) => {
      done = completeBuilds(s, now);
      refined = completeRefining(s, now);
    });
    for (const build of done) this.emitEvent({ type: "built", build });
    for (const job of refined) this.emitEvent({ type: "refined", job });
  }

  /** Banked gold right now (what you can spend). */
  goldNow(): number {
    return goldAt(this.state, this.now(), DATA.balance);
  }

  /** Gold waiting in each island's bubble right now. */
  bubbles(): Map<string, number> {
    return pendingAt(this.state, this.now(), DATA.balance);
  }

  /** Tap an island's gold bubble. Returns the gold banked (throws GoldError if the Storehouse is full). */
  collect(island: string): number {
    let got = 0;
    this.update((s) => (got = collectGold(s, island, this.now(), DATA.balance)));
    if (got) this.emitEvent({ type: "action", action: "goldCollected" });
    return got;
  }

  /** The app came back from the background: that time counts as closed. */
  resume(): number {
    const earned = settleOffline(this.state, this.now(), DATA.balance);
    this.update(() => {});
    this.tick();
    return earned;
  }

  /** Bank gold up to now (before saving, or when leaving the app). */
  settle(): void {
    settleGold(this.state, this.now(), DATA.balance);
  }

  onEvent(fn: EventListener): () => void {
    this.eventListeners.add(fn);
    return () => this.eventListeners.delete(fn);
  }

  emitEvent(e: GameEvent): void {
    for (const fn of this.eventListeners) fn(e);
  }

  /** Apply a change to the state, notify the UI and schedule an autosave. */
  update(change: (s: GameState) => void): void {
    // Bank passive gold first, so spending sees the real amount and the rate change starts now.
    settleGold(this.state, this.now(), DATA.balance);
    change(this.state);
    this.emit();
    this.scheduleSave();
  }

  /** Replace the whole state (import / reset). */
  replace(state: GameState): void {
    this.state = state;
    this.clock.offset = state.clockOffsetMs;
    settleOffline(state, this.now(), DATA.balance);
    this.emit();
    void this.saveNow();
  }

  /** Debug: jump the clock forward. The skipped time counts as if the app stayed open. */
  skipTime(ms: number): void {
    settleGold(this.state, this.now(), DATA.balance);
    this.clock.skip(ms);
    this.update((s) => (s.clockOffsetMs = this.clock.offset));
    this.tick();
  }

  async reset(): Promise<void> {
    await deleteSave();
    this.replace(newGame(DATA, Date.now()));
  }

  private emit(): void {
    for (const fn of this.listeners) fn(this.state);
  }

  private scheduleSave(): void {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.saveNow(), DATA.balance.save.autosaveDebounceMs);
  }

  saveNow(): Promise<void> {
    window.clearTimeout(this.saveTimer);
    settleGold(this.state, this.now(), DATA.balance);
    this.state.savedAt = this.now();
    const snapshot = structuredClone(this.state);
    this.saving = this.saving.then(() => writeSave(snapshot)).catch((e) => console.error("Save failed", e));
    return this.saving;
  }
}
