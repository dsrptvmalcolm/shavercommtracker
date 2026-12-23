import { describe, expect, it } from "vitest";
import {
  closedPotRows,
  closeFigures,
  closeFiguresSchema,
  notIncludedIds,
  openPotRows,
  potIfClosedNow,
  waitingQueue,
} from "./pot-review";
import { linkHost, type PointRequest } from "./request";

const ANN = "11111111-1111-4111-8111-111111111111";
const BEN = "22222222-2222-4222-8222-222222222222";
const CAM = "33333333-3333-4333-8333-333333333333";

let nextId = 0;
const req = (over: Partial<PointRequest> = {}): PointRequest => ({
  id: `r${++nextId}`,
  staffId: ANN,
  itemId: "social",
  workDate: "2027-01-10",
  month: "2027-01",
  note: "Posted a walkaround",
  link: null,
  photoPath: null,
  status: "approved",
  declineReason: null,
  createdAt: "2027-01-10T15:00:00.000001+00:00",
  updatedAt: "2027-01-10T15:00:00.000001+00:00",
  ...over,
});

describe("waitingQueue", () => {
  it("keeps waiting requests from active people in every month that isn't closed, in order", () => {
    const requests = [
      req({ id: "feb", status: "waiting", month: "2027-02" }),
      req({ id: "jan", status: "waiting" }),
      req({ id: "mar", status: "waiting", month: "2027-03", staffId: BEN }),
      req({ id: "left", status: "waiting", month: "2027-02", staffId: CAM }),
      req({ id: "approved", month: "2027-02" }),
      req({ id: "declined", month: "2027-02", status: "declined" }),
    ];
    const ids = waitingQueue(requests, new Set([ANN, BEN]), new Set(["2027-01"])).map((r) => r.id);
    expect(ids).toEqual(["feb", "mar"]);
  });
});

describe("closing an open pot", () => {
  const requests = [
    req({ staffId: BEN }),
    req({ staffId: ANN }),
    req({ staffId: ANN, itemId: "review" }),
    req({ staffId: CAM }),
    req({ staffId: BEN, status: "waiting" }),
  ];
  const rows = openPotRows(100, requests, new Set([ANN, BEN]));

  it("splits the whole pot between active people, most points first", () => {
    expect(rows).toEqual([
      { staffId: ANN, points: 2, byItem: { social: 1, review: 1 }, amount: 66.67 },
      { staffId: BEN, points: 1, byItem: { social: 1 }, amount: 33.33 },
    ]);
  });

  it("submits exactly the rows on screen, as JSON numbers", () => {
    const sent = JSON.parse(JSON.stringify(closeFigures({ cars: 2, perCar: 50 }, rows)));
    expect(sent).toEqual({
      cars: 2,
      per_car: 50,
      payouts: [
        { staff_id: ANN, points: 2, amount: 66.67 },
        { staff_id: BEN, points: 1, amount: 33.33 },
      ],
    });
    expect(closeFiguresSchema.parse(sent)).toEqual(sent);
  });

  it("keeps people with points when no cars sold", () => {
    expect(openPotRows(0, requests, new Set([ANN, BEN])).map((r) => r.amount)).toEqual([0, 0]);
  });

  it("submits an empty list when nobody has points", () => {
    expect(closeFigures({ cars: 3, perCar: 50 }, openPotRows(150, [], new Set([ANN]))).payouts).toEqual([]);
  });

  it("names people left out once each", () => {
    expect(notIncludedIds([...requests, req({ staffId: CAM })], new Set([ANN, BEN]))).toEqual([CAM]);
  });
});

describe("closeFiguresSchema", () => {
  const good = { cars: 2, per_car: 50, payouts: [{ staff_id: ANN, points: 1, amount: 100 }] };
  it.each([
    ["text instead of a number", { ...good, cars: "2" }],
    ["part of a car", { ...good, cars: 1.5 }],
    ["no payouts", { cars: 2, per_car: 50 }],
    ["a negative payout", { ...good, payouts: [{ staff_id: ANN, points: 1, amount: -1 }] }],
    ["an amount sent as text", { ...good, payouts: [{ staff_id: ANN, points: 1, amount: "100" }] }],
    ["a bad staff id", { ...good, payouts: [{ staff_id: "ann", points: 1, amount: 100 }] }],
  ])("refuses %s", (_, input) => {
    expect(closeFiguresSchema.safeParse(input).success).toBe(false);
  });
});

describe("closedPotRows", () => {
  it("shows the stored points and amounts, even for someone who is no longer active", () => {
    const requests = [req({ staffId: CAM }), req({ staffId: CAM, itemId: "review" }), req({ staffId: BEN })];
    expect(closedPotRows([{ staffId: CAM, points: 2, amount: 81.25 }], requests)).toEqual([
      { staffId: CAM, points: 2, amount: 81.25, byItem: { social: 1, review: 1 } },
    ]);
  });
});

describe("potIfClosedNow", () => {
  it("is null while the deals still match", () => {
    expect(potIfClosedNow({ perCar: 50.1, pot: 150.3 }, 3)).toBeNull();
  });
  it("uses the stored rate when they don't", () => {
    expect(potIfClosedNow({ perCar: 50, pot: 1850 }, 36)).toBe(1800);
  });
});

describe("linkHost", () => {
  it("returns the site a link really opens", () => {
    expect(linkHost("https://facebook.com@evil.example/x")).toBe("evil.example");
    expect(linkHost("https://www.facebook.com/x")).toBe("www.facebook.com");
  });
  it("returns null when it can't be read or isn't a web link", () => {
    expect(linkHost("https://exa mple")).toBeNull();
    expect(linkHost("http://[bad")).toBeNull();
    expect(linkHost("javascript:alert(1)")).toBeNull();
  });
});
