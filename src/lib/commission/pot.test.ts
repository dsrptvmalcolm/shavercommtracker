import { describe, expect, it } from "vitest";
import { estimateShare, splitPot } from "./pot";
import type { PotShare } from "./pot";

const amounts = (r: PotShare[]) => Object.fromEntries(r.map((s) => [s.staffId, s.amount]));
const total = (r: PotShare[]) => Math.round(r.reduce((t, s) => t + s.amount * 100, 0));

describe("splitPot", () => {
  it("pays each person their percentage of the points", () => {
    expect(amounts(splitPot(3000, [{ staffId: "a", points: 10 }, { staffId: "b", points: 30 }]))).toEqual({ a: 750, b: 2250 });
  });

  it("shares add up to the pot exactly", () => {
    const r = splitPot(100, ["a", "b", "c"].map((staffId) => ({ staffId, points: 1 })));
    expect(total(r)).toBe(10000);
    expect(amounts(r)).toEqual({ a: 33.34, b: 33.33, c: 33.33 });
  });

  it("gives leftover cents to the largest remainders", () => {
    expect(amounts(splitPot(0.05, [{ staffId: "a", points: 2 }, { staffId: "b", points: 1 }]))).toEqual({ a: 0.03, b: 0.02 });
  });

  it("does not depend on input order", () => {
    const s = [{ staffId: "b", points: 1 }, { staffId: "a", points: 1 }, { staffId: "c", points: 1 }];
    expect(amounts(splitPot(100, s))).toEqual(amounts(splitPot(100, [...s].reverse())));
  });

  it("one person with every point gets the whole pot", () => {
    expect(amounts(splitPot(1850, [{ staffId: "a", points: 3 }]))).toEqual({ a: 1850 });
  });

  it("leaves out people with no points, and pays nothing when nobody has any", () => {
    expect(splitPot(500, [{ staffId: "a", points: 1 }, { staffId: "b", points: 0 }])).toHaveLength(1);
    expect(splitPot(500, [{ staffId: "a", points: 0 }])).toEqual([]);
  });
});

describe("estimateShare", () => {
  it("estimates a share, and is zero with no team points", () => {
    expect(estimateShare(1850, 6, 24)).toBe(462.5);
    expect(estimateShare(1850, 0, 0)).toBe(0);
  });
});
