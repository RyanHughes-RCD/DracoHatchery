import { describe, expect, it } from "vitest";
import { hourOf, SKY, skyAt } from "../src/core/sky";

describe("time of day", () => {
  it("is full daylight at noon with no stars, and starry and dim at midnight", () => {
    expect(skyAt(12).light).toEqual([1, 1, 1]);
    expect(skyAt(12).stars).toBe(0);
    expect(skyAt(0).stars).toBe(1);
    expect(Math.max(...skyAt(0).light)).toBeLessThan(1);
  });

  it("blends smoothly and wraps around midnight", () => {
    expect(skyAt(23.99).top).toBe(skyAt(0).top);
    expect(skyAt(24).top).toBe(skyAt(0).top);
    const a = skyAt(18.5), b = skyAt(18.6);
    expect(Math.abs(a.stars - b.stars)).toBeLessThan(0.1);
    expect(skyAt(6.5).top).not.toBe(skyAt(12).top);
  });

  it("has keys covering the whole day in order, and reads clock times", () => {
    const hours = SKY.keys.map((k) => k.hour);
    expect(hours[0]).toBe(0);
    expect(hours.at(-1)).toBe(24);
    expect([...hours].sort((x, y) => x - y)).toEqual(hours);
    expect(hourOf(new Date(2026, 0, 1, 13, 30))).toBe(13.5);
  });
});
