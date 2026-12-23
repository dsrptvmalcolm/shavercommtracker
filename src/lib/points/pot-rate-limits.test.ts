import { describe, expect, it } from "vitest";
import { potPerCarSchema } from "./pot-rate";

describe("potPerCarSchema commas and ceiling", () => {
  it.each([
    ["1,250", 1250],
    ["1,250.50", 1250.5],
    ["10,000", 10000],
    ["10000.00", 10000],
  ])("accepts thousands separators and the limit: %j", (input, expected) => {
    expect(potPerCarSchema.parse(input)).toBe(expected);
  });

  it.each(["62,50", "1,25", "1,2500", "12,50.00", ",500", "0,500", "1,250,"])("refuses a misplaced comma: %j", (input) => {
    expect(potPerCarSchema.safeParse(input).success).toBe(false);
  });

  it.each(["10000.01", "10,001", "1000000000", "9".repeat(400)])("refuses more than $10,000: %j", (input) => {
    expect(potPerCarSchema.safeParse(input).error?.issues[0]?.message).toBe("Points pot per car can't be more than $10,000");
  });
});
