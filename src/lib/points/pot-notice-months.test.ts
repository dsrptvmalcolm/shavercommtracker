import { describe, expect, it } from "vitest";
import { potMonthName, potMonthsToCheck } from "./pot-notice-months";

const START = "2027-01";

describe("potMonthsToCheck", () => {
  it("checks a finished month being viewed, and only that one", () => {
    expect(potMonthsToCheck("2027-01", "2027-02", START)).toEqual(["2027-01"]);
    expect(potMonthsToCheck("2027-02", "2027-09", START)).toEqual(["2027-02"]);
  });

  it("checks the months before the current month, never before the start", () => {
    expect(potMonthsToCheck("2027-02", "2027-02", START)).toEqual(["2027-01"]);
    expect(potMonthsToCheck("2027-03", "2027-03", START)).toEqual(["2027-01", "2027-02"]);
  });

  it("looks back three months at most, oldest first", () => {
    expect(potMonthsToCheck("2027-08", "2027-08", START)).toEqual(["2027-05", "2027-06", "2027-07"]);
  });

  it("checks nothing in the first month or before it", () => {
    expect(potMonthsToCheck("2027-01", "2027-01", START)).toEqual([]);
    expect(potMonthsToCheck("2026-12", "2026-12", START)).toEqual([]);
    expect(potMonthsToCheck("2026-12", "2027-03", START)).toEqual([]);
  });

  it("crosses a year change", () => {
    expect(potMonthsToCheck("2028-01", "2028-01", START)).toEqual(["2027-10", "2027-11", "2027-12"]);
    expect(potMonthsToCheck("2028-02", "2028-02", START)).toEqual(["2027-11", "2027-12", "2028-01"]);
  });

  it("checks nothing for a future month", () => {
    expect(potMonthsToCheck("2027-06", "2027-05", START)).toEqual([]);
  });
});

describe("potMonthName", () => {
  it("leaves the year off for the current year", () => {
    expect(potMonthName("2027-01", "2027-02")).toBe("January");
  });

  it("adds the year otherwise", () => {
    expect(potMonthName("2027-12", "2028-01")).toBe("December 2027");
  });
});
