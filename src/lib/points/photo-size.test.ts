import { describe, expect, it } from "vitest";
import { fitWithin } from "./photo-size";

describe("fitWithin", () => {
  it("shrinks the long edge to the limit and keeps the shape", () => {
    expect(fitWithin(4032, 3024, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3024, 4032, 1600)).toEqual({ width: 1200, height: 1600 });
  });

  it("never enlarges a small photo", () => {
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(1600, 900, 1600)).toEqual({ width: 1600, height: 900 });
  });

  it("returns whole pixels, never 0", () => {
    expect(fitWithin(1601, 1067, 1600)).toEqual({ width: 1600, height: 1066 });
    expect(fitWithin(20000, 3, 1600)).toEqual({ width: 1600, height: 1 });
  });
});
