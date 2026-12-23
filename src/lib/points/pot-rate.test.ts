import { describe, expect, it } from "vitest";
import { potPerCarSchema } from "./pot-rate";

describe("potPerCarSchema", () => {
  it.each([
    ["50", 50],
    ["0", 0],
    ["62.5", 62.5],
    ["62.25", 62.25],
    [".5", 0.5],
    ["$1,000.00", 1000],
    [" 75 ", 75],
  ])("reads %j as %d", (input, expected) => {
    expect(potPerCarSchema.parse(input)).toBe(expected);
  });

  it.each(["", "   ", "$", "-1", "-0.01", "50.125", "1e2", "0x10", "Infinity", "fifty", undefined])(
    "refuses %j",
    (input) => {
      expect(potPerCarSchema.safeParse(input).success).toBe(false);
    },
  );

  it("says what to enter, whether the field is blank or missing", () => {
    for (const input of ["", undefined]) {
      expect(potPerCarSchema.safeParse(input).error?.issues[0]?.message).toBe(
        "Points pot per car must be 0 or more, with no more than 2 decimals",
      );
    }
  });
});
