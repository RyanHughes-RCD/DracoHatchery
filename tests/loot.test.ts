import { describe, expect, it } from "vitest";
import { DATA } from "../src/core/data";
import { migrate } from "../src/core/save";
import { newGame, SAVE_VERSION } from "../src/core/state";

describe("found loot", () => {
  it("a new game has found nothing", () => {
    expect(newGame(DATA, 0, 1).foundItems).toEqual([]);
  });
  it("migrating a v8 save counts what's already in the bag as found", () => {
    const s = newGame(DATA, 0, 1) as unknown as Record<string, unknown>;
    delete s.foundItems;
    s.version = 8;
    s.inventory = { acorn: 3, venison: 0 };
    const out = migrate(s);
    expect(out.version).toBe(SAVE_VERSION);
    expect(out.foundItems).toEqual(["acorn"]);
  });
});

describe("tutorial save", () => {
  it("a new game starts the tutorial with a little gold in the home bubble", () => {
    const s = newGame(DATA, 0, 1);
    expect(s.tutorial).toEqual({ step: 0, done: false });
    expect(s.pendingGold.home).toBe(DATA.balance.start.goldBubble);
  });
  it("older saves skip the tutorial", () => {
    const s = newGame(DATA, 0, 1) as unknown as Record<string, unknown>;
    delete s.tutorial;
    s.version = 9;
    expect(migrate(s).tutorial).toEqual({ step: 0, done: true });
  });
});
