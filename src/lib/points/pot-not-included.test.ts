import { describe, expect, it } from "vitest";
import { notIncludedIds } from "./pot-review";
import type { PointRequest, PointStatus } from "./request";

const req = (staffId: string, status: PointStatus): PointRequest => ({
  id: `${staffId}-${status}`,
  staffId,
  itemId: "social",
  workDate: "2027-01-10",
  month: "2027-01",
  note: "Posted a walkaround",
  link: null,
  photoPath: null,
  status,
  declineReason: null,
  createdAt: "2027-01-10T15:00:00.000001+00:00",
  updatedAt: "2027-01-10T15:00:00.000001+00:00",
});

describe("notIncludedIds", () => {
  it("names someone left out whose requests are all still waiting", () => {
    expect(notIncludedIds([req("ann", "approved"), req("cam", "waiting")], new Set(["ann"]))).toEqual(["cam"]);
  });

  it("names someone with approved and waiting requests once", () => {
    expect(notIncludedIds([req("cam", "approved"), req("cam", "waiting")], new Set(["ann"]))).toEqual(["cam"]);
  });

  it("leaves out people with only declined requests, and people in the split", () => {
    expect(notIncludedIds([req("cam", "declined"), req("ann", "waiting")], new Set(["ann"]))).toEqual([]);
  });
});
