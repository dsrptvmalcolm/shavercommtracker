import { describe, expect, it } from "vitest";
import { historyMonths } from "./history-months";

describe("historyMonths", () => {
  it("starts at the first month with a record, newest first", () => {
    expect(historyMonths(["2027-02", "2026-12"], "2027-03")).toEqual(["2027-03", "2027-02", "2027-01", "2026-12"]);
  });

  it("includes a new hire's month that has only a pot payout", () => {
    const units = ["2027-02"];
    const payouts = ["2027-01"];
    expect(historyMonths([...units, ...payouts], "2027-02")).toEqual(["2027-02", "2027-01"]);
  });

  it("includes the payout month when there are no cars at all", () => {
    expect(historyMonths(["2027-01"], "2027-02")).toEqual(["2027-02", "2027-01"]);
  });

  it("shows only the current month when nothing is recorded", () => {
    expect(historyMonths([], "2027-02")).toEqual(["2027-02"]);
  });

  it("still shows the current month when the only record is in a later one", () => {
    expect(historyMonths(["2027-04"], "2027-02")).toEqual(["2027-02"]);
  });
});
