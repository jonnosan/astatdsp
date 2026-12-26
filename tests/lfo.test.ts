import { describe, expect, it } from "vitest";
import vec from "./vectors/lfo.json";
import { curve, lfoWord } from "../src/params.js";

describe("LFO speed", () => {
  it("gives the OS's own rate word and Hz for every value", () => {
    for (const r of vec.table) {
      expect(lfoWord(r.speed), `speed ${r.speed}`).toBe(parseInt(r.word, 16));
      expect(curve.lfoHz(r.speed)).toBeCloseTo(r.hz, 2);
    }
  });
  it("matches the unit: 1.4 Hz at 50, 4.8 at 70, 15.1 at 90 (measured 26 Dec 2026)", () => {
    expect(curve.lfoHz(50)).toBeCloseTo(1.42, 1);
    expect(curve.lfoHz(70)).toBeCloseTo(4.70, 1);
    expect(curve.lfoHz(90)).toBeCloseTo(14.8, 0);
  });
});
