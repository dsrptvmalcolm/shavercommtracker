import { z } from "zod";
import { splitPot, type PotShare } from "../commission/pot";
import { standingsFor, type PointRequest } from "./request";

export type PotRow = PotShare & { byItem: Record<string, number> };

/** Requests an admin can decide: waiting, from active people, in months whose pot isn't closed. Keeps the order given. */
export const waitingQueue = <T extends Pick<PointRequest, "status" | "staffId" | "month">>(
  requests: T[],
  activeIds: ReadonlySet<string>,
  closedMonths: ReadonlySet<string>,
): T[] =>
  requests.filter((r) => r.status === "waiting" && activeIds.has(r.staffId) && !closedMonths.has(r.month));

/** What each person would be paid if the pot closed now. Pass one month's requests. */
export const openPotRows = (pot: number, requests: PointRequest[], activeIds: ReadonlySet<string>): PotRow[] => {
  const standings = standingsFor(requests, activeIds);
  const amounts = new Map(splitPot(pot, standings).map((s) => [s.staffId, s.amount]));
  return standings.map((s) => ({ ...s, amount: amounts.get(s.staffId) ?? 0 }));
};

/** A closed month's stored points and amounts, with the item counts behind them. Pass that month's requests. */
export const closedPotRows = (payouts: PotShare[], requests: PointRequest[]): PotRow[] => {
  const standings = standingsFor(requests, new Set(payouts.map((p) => p.staffId)));
  const byItem = new Map(standings.map((s) => [s.staffId, s.byItem]));
  return payouts.map((p) => ({ ...p, byItem: byItem.get(p.staffId) ?? {} }));
};

/**
 * People with approved or waiting requests who aren't in the split, so someone made inactive by mistake is noticed.
 * Pass one month's requests.
 */
export const notIncludedIds = (requests: PointRequest[], includedIds: ReadonlySet<string>): string[] => [
  ...new Set(requests.filter((r) => r.status !== "declined" && !includedIds.has(r.staffId)).map((r) => r.staffId)),
];

/** The figures an admin reviewed, in the shape `close_pot` checks. The database verifies the amounts. */
export const closeFiguresSchema = z.object({
  cars: z.number().int().nonnegative(),
  per_car: z.number().nonnegative(),
  payouts: z.array(
    z.object({ staff_id: z.guid(), points: z.number().int().positive(), amount: z.number().nonnegative() }),
  ),
});

export type CloseFigures = z.infer<typeof closeFiguresSchema>;

export const closeFigures = (pot: { cars: number; perCar: number }, rows: PotRow[]): CloseFigures => ({
  cars: pot.cars,
  per_car: pot.perCar,
  payouts: rows.map((r) => ({ staff_id: r.staffId, points: r.points, amount: r.amount })),
});

/** The pot at the stored rate and today's car count, or null when it still matches what was closed. */
export const potIfClosedNow = (closed: { perCar: number; pot: number }, liveCars: number): number | null => {
  const cents = Math.round(liveCars * closed.perCar * 100);
  return cents === Math.round(closed.pot * 100) ? null : cents / 100;
};
