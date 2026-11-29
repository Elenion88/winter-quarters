import { describe, expect, it } from "vitest";
import { createMulberry32, hashString, mixSeeds, nextInt, nextIntInclusive } from "./prng.js";

describe("mulberry32", () => {
  it("replays the same stream from the same seed", () => {
    const a = createMulberry32(0xc0ffee);
    const b = createMulberry32(0xc0ffee);
    for (let index = 0; index < 64; index += 1) {
      expect(a()).toBe(b());
    }
  });

  it("stays in [0, 1)", () => {
    const rng = createMulberry32(1);
    for (let index = 0; index < 256; index += 1) {
      const value = rng();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it("mixes seed lanes stably", () => {
    expect(mixSeeds(1, 2, 3)).toBe(mixSeeds(1, 2, 3));
    expect(mixSeeds(1, 2, 3)).not.toBe(mixSeeds(3, 2, 1));
    expect(hashString("twin-rivers")).toBe(hashString("twin-rivers"));
  });

  it("draws inclusive and exclusive ints inside bounds", () => {
    const rng = createMulberry32(99);
    for (let index = 0; index < 100; index += 1) {
      const exclusive = nextInt(rng, 5);
      expect(exclusive).toBeGreaterThanOrEqual(0);
      expect(exclusive).toBeLessThan(5);
      const inclusive = nextIntInclusive(rng, 2, 4);
      expect(inclusive).toBeGreaterThanOrEqual(2);
      expect(inclusive).toBeLessThanOrEqual(4);
    }
  });
});
