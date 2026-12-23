import { describe, expect, it } from "vitest";
import { storeRoster } from "./store-roster";

const ann = { id: "ann" };
const ben = { id: "ben" };
const cam = { id: "cam" };

describe("storeRoster", () => {
  it("lists someone with only a pot payout but doesn't count them", () => {
    expect(storeRoster([ann, ben, cam], new Set(["ann", "cam"]), new Set(["ben"]))).toEqual({
      listed: [ann, ben, cam],
      teamSize: 2,
    });
  });

  it("counts a team member with a pot payout once", () => {
    expect(storeRoster([ann, ben], new Set(["ann", "ben"]), new Set(["ann"]))).toEqual({
      listed: [ann, ben],
      teamSize: 2,
    });
  });

  it("leaves out anyone who is neither", () => {
    expect(storeRoster([ann, ben], new Set(["ann"]), new Set())).toEqual({ listed: [ann], teamSize: 1 });
  });

  it("counts nobody when every row is only a payout", () => {
    expect(storeRoster([ann], new Set(), new Set(["ann"]))).toEqual({ listed: [ann], teamSize: 0 });
  });
});
