import type { PotSummary } from "@/lib/data";
import { money, money0 } from "@/lib/format";
import { monthLabel } from "@/lib/months";

const dollars = (n: number) => (Number.isInteger(n) ? money0(n) : money(n));

/** A month's pot and how it adds up. Sits inside a card. */
export function PotSize({ month, pot }: { month: string; pot: PotSummary }) {
  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <h2 className="eyebrow">{monthLabel(month).split(" ")[0]} pot</h2>
        {pot.closed && <span className="chip bg-surface-subtle text-on-surface-muted">Pot closed</span>}
      </div>
      <p className="display mt-2 text-5xl text-primary">{dollars(pot.pot)}</p>
      <p className="mt-2 text-sm text-on-surface-muted">
        {pot.cars} {pot.cars === 1 ? "car" : "cars"} sold × {dollars(pot.perCar)} each
      </p>
    </div>
  );
}
