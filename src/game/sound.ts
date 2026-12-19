// Sound hooks: sfx("coins") plays that moment's sound from src/data/sounds.json — an audio file
// if one is set, else a tiny synthesised chiptune sound. Settings (sound and music on/off) are per
// device in localStorage, not in the save. iOS only allows audio after a touch, so the context is
// created and resumed on the first tap.
import soundsJson from "../data/sounds.json";

interface Note {
  wave: "square" | "triangle" | "sine" | "sawtooth" | "noise";
  f: number;
  to?: number;
  at: number;
  dur: number;
  vol: number;
}
interface SoundDef {
  file?: string;
  notes?: Note[];
}
interface SoundsData {
  masterVolume: number;
  music: string | null;
  musicVolume: number;
  sounds: Record<string, SoundDef>;
}

const DATA = soundsJson as unknown as SoundsData;
export type SoundName = keyof typeof soundsJson.sounds;

const SETTINGS_KEY = "draco.sound";
interface Settings {
  sfx: boolean;
  music: boolean;
}

function loadSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}");
    return { sfx: raw.sfx !== false, music: raw.music !== false };
  } catch {
    return { sfx: true, music: true };
  }
}

class SoundEngine {
  settings = loadSettings();
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private files = new Map<string, Promise<AudioBuffer | null>>();
  private musicEl: HTMLAudioElement | null = null;
  private lastPlayed = new Map<string, number>();

  /** Call once at start-up: the first touch unlocks audio. */
  install(): void {
    const unlock = () => {
      this.ensure();
      void this.ctx?.resume();
      this.syncMusic();
    };
    window.addEventListener("pointerdown", unlock, { capture: true });
    window.addEventListener("touchend", unlock, { capture: true });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") this.musicEl?.pause();
      else this.syncMusic();
    });
  }

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = DATA.masterVolume;
    this.master.connect(this.ctx.destination);
    const len = Math.floor(this.ctx.sampleRate * 0.5);
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    return this.ctx;
  }

  play(name: SoundName): void {
    if (!this.settings.sfx) return;
    const def = DATA.sounds[name];
    const ctx = this.ensure();
    if (!def || !ctx || !this.master || ctx.state !== "running") return;
    // The same sound twice within 40 ms (e.g. a tap that also opens a sheet) plays once.
    const t = performance.now();
    if (t - (this.lastPlayed.get(name) ?? -1e9) < 40) return;
    this.lastPlayed.set(name, t);
    if (def.file) void this.playFile(def.file);
    else for (const n of def.notes ?? []) this.playNote(ctx, n);
  }

  private playNote(ctx: AudioContext, n: Note): void {
    const t0 = ctx.currentTime + n.at;
    const end = t0 + n.dur;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, n.vol), t0 + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    gain.connect(this.master!);
    let src: AudioScheduledSourceNode;
    if (n.wave === "noise") {
      const s = ctx.createBufferSource();
      s.buffer = this.noise;
      const band = ctx.createBiquadFilter();
      band.type = "bandpass";
      band.Q.value = 1.2;
      band.frequency.setValueAtTime(n.f, t0);
      if (n.to) band.frequency.exponentialRampToValueAtTime(n.to, end);
      s.connect(band).connect(gain);
      src = s;
    } else {
      const o = ctx.createOscillator();
      o.type = n.wave;
      o.frequency.setValueAtTime(n.f, t0);
      if (n.to) o.frequency.exponentialRampToValueAtTime(n.to, end);
      o.connect(gain);
      src = o;
    }
    src.start(t0);
    src.stop(end + 0.02);
  }

  private async playFile(file: string): Promise<void> {
    const ctx = this.ctx!;
    if (!this.files.has(file))
      this.files.set(
        file,
        fetch(import.meta.env.BASE_URL + file)
          .then((r) => r.arrayBuffer())
          .then((b) => ctx.decodeAudioData(b))
          .catch(() => null),
      );
    const buf = await this.files.get(file);
    if (!buf) return;
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.connect(this.master!);
    s.start();
  }

  private syncMusic(): void {
    if (!DATA.music) return;
    if (!this.musicEl) {
      this.musicEl = new Audio(import.meta.env.BASE_URL + DATA.music);
      this.musicEl.loop = true;
      this.musicEl.volume = DATA.musicVolume;
    }
    if (this.settings.music && document.visibilityState === "visible") void this.musicEl.play().catch(() => {});
    else this.musicEl.pause();
  }

  /** Whether a music track is set in sounds.json (the Menu only offers the toggle then). */
  get hasMusic(): boolean {
    return !!DATA.music;
  }

  set(change: Partial<Settings>): void {
    this.settings = { ...this.settings, ...change };
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {
      // Private mode: the setting just won't stick.
    }
    this.syncMusic();
  }
}

export const sound = new SoundEngine();
export const sfx = (name: SoundName): void => sound.play(name);
