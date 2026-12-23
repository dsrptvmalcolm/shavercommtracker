import Link from "next/link";
import { getPointsStartMonth, isPotPending } from "@/lib/data";
import { currentMonth } from "@/lib/months";
import { potMonthName, potMonthsToCheck } from "@/lib/points/pot-notice-months";

// The notice is a nicety: a failed read must never take down the page
const logFailure = (err: unknown) => console.error("pot notice failed:", (err as Error).message);

/** Shown on pay screens while a finished month's points pot is still open. */
export async function PotNotice({ month, admin }: { month: string; admin: boolean }) {
  const current = currentMonth();
  const start = await getPointsStartMonth().catch(logFailure);
  if (!start) return null;
  const checked = await Promise.all(
    potMonthsToCheck(month, current, start).map(async (m) => ({
      month: m,
      pending: await isPotPending(m).catch(logFailure),
    })),
  );
  const pending = checked.filter((c) => c.pending);
  if (pending.length === 0) return null;
  return (
    <div className="card border-primary/40 px-4 py-2 text-sm">
      {pending.map((p) => (
        <Link key={p.month} href={`/points?month=${p.month}`} className="flex min-h-11 items-center gap-2 font-bold text-primary hover:underline">
          {potMonthName(p.month, current)} points pot not closed yet
          <span aria-hidden="true">→</span>
        </Link>
      ))}
      {admin && <p className="pb-2 text-on-surface-muted">Close {pending.length > 1 ? "them" : "it"} before you run pay.</p>}
    </div>
  );
}
