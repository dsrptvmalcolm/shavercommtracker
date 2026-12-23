import { monthLabel } from "@/lib/months";

/** Shown instead of a pot for months before points began. */
export function PointsStart({ startMonth }: { startMonth: string }) {
  return <p className="card p-6 text-sm text-on-surface-muted">Points start {monthLabel(startMonth).split(" ")[0]} 1</p>;
}
