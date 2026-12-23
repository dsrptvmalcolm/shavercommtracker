import { describe, expect, it } from "vitest";
import { myShare } from "./my-share";
import { requestSchemaAt } from "./request";

const open = { pot: 1250, teamPoints: 12, closed: false };
const requests = [
  { status: "approved" as const },
  { status: "approved" as const },
  { status: "approved" as const },
  { status: "waiting" as const },
  { status: "declined" as const },
];

describe("myShare", () => {
  it("estimates from approved points only while the pot is open", () => {
    expect(myShare(open, requests, undefined, true)).toEqual({ points: 3, share: 312.5 });
  });

  it("gives someone inactive nothing", () => {
    expect(myShare(open, requests, undefined, false)).toEqual({ points: 0, share: 0 });
  });

  it("shows zero when nobody has points", () => {
    expect(myShare({ ...open, teamPoints: 0 }, [], undefined, true)).toEqual({ points: 0, share: 0 });
  });

  it("shows exactly what was paid once closed, even to someone inactive since", () => {
    const closed = { ...open, closed: true };
    expect(myShare(closed, requests, { points: 2, amount: 208.34 }, false)).toEqual({ points: 2, share: 208.34 });
    expect(myShare(closed, requests, undefined, true)).toEqual({ points: 0, share: 0 });
  });
});

describe("requestSchema notes", () => {
  const schema = requestSchemaAt(() => new Date("2027-02-01T05:00:00Z"));
  const messages = (item_id: string, note: string) =>
    schema.safeParse({ item_id, work_date: "2027-01-31", note }).error?.issues.map((i) => i.message);

  it("lets lot org go without a note, link or photo", () => {
    expect(messages("lot_org", "  ")).toBeUndefined();
  });

  it("asks for a note on everything else, but never a link or photo", () => {
    for (const item of ["social", "review", "marketplace"]) {
      expect(messages(item, " ")).toEqual(["Add a note"]);
      expect(messages(item, "Done")).toBeUndefined();
    }
  });
});
