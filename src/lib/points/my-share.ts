import { estimateShare, type PotShare } from "../commission/pot";
import type { PointRequest } from "./request";

type Pot = { pot: number; teamPoints: number; closed: boolean };

/** One person's points and share of a month's pot: what was paid once it's closed, an estimate until then. */
export const myShare = (
  pot: Pot,
  requests: Pick<PointRequest, "status">[],
  payout: Pick<PotShare, "points" | "amount"> | undefined,
  active: boolean,
): { points: number; share: number } => {
  if (pot.closed) return { points: payout?.points ?? 0, share: payout?.amount ?? 0 };
  // Someone inactive has no share, and the team total already leaves them out
  const points = active ? requests.filter((r) => r.status === "approved").length : 0;
  return { points, share: estimateShare(pot.pot, points, pot.teamPoints) };
};
