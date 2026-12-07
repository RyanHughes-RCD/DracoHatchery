// Holds the live game state, the clock and lookups, and autosaves after every change.
import { GameClock } from "../core/clock";
import { DATA } from "../core/data";
import { Elements } from "../core/elements";
import { migrate } from "../core/save";
import { newGame, type GameState } from "../core/state";
import { backupUnreadable, readSave, writeSave, deleteSave } from "./storage";

type Listener = (state: GameState) => void;

/** One-off happenings the world or UI may want to animate. */
export type GameEvent = { type: "fed" | "hatched"; dragonId: number };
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

  private constructor(public state: GameState) {
    this.clock = new GameClock(state.clockOffsetMs);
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
    for (const fn of [...this.tickListeners]) fn();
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
    change(this.state);
    this.emit();
    this.scheduleSave();
  }

  /** Replace the whole state (import / reset). */
  replace(state: GameState): void {
    this.state = state;
    this.clock.offset = state.clockOffsetMs;
    this.emit();
    void this.saveNow();
  }

  skipTime(ms: number): void {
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
    this.state.savedAt = this.now();
    const snapshot = structuredClone(this.state);
    this.saving = this.saving.then(() => writeSave(snapshot)).catch((e) => console.error("Save failed", e));
    return this.saving;
  }
}
