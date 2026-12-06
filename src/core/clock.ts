// The one source of "now" for every timer. Real wall-clock time plus a debug offset,
// so skipping time in the debug panel moves every timer together and survives reloads.

export class GameClock {
  constructor(
    private offsetMs = 0,
    private realNow: () => number = () => Date.now(),
  ) {}

  now(): number {
    return this.realNow() + this.offsetMs;
  }

  get offset(): number {
    return this.offsetMs;
  }

  set offset(ms: number) {
    this.offsetMs = ms;
  }

  skip(ms: number): void {
    this.offsetMs += ms;
  }
}
