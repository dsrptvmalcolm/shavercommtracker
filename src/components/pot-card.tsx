import Link from "next/link";
import { PointsStart } from "@/app/(app)/points/points-start";
import { getPointRequests, getPointsStartMonth, getPotPayouts, getPotSummary, getWaitingPointCount, type PotSummary, type Staff } from "@/lib/data";
import { money } from "@/lib/format";
import { currentMonth } from "@/lib/months";
import { myShare } from "@/lib/points/my-share";
import { PotSize } from "./pot-size";

/** With more team points than this, one block per point gets too thin to read on a phone. */
const MAX_BLOCKS = 24;

// The card is an extra on these pages: a failed read must never take them down
const orNull = async <T,>(read: Promise<T>): Promise<T | null> => {
  try {
    return await read;
  } catch (err) {
    console.error("pot card failed:", (err as Error).message);
    return null;
  }
};

/** The month's pot, or what to show instead: nothing for months without one, the start date until points begin. */
const loadPot = async (month: string): Promise<{ startMonth: string; pot: PotSummary | null } | null> => {
  const current = currentMonth();
  if (month > current) return null;
  const startMonth = await getPointsStartMonth();
  if (month < startMonth) return month === current ? { startMonth, pot: null } : null;
  return { startMonth, pot: await getPotSummary(month) };
};

const loadMine = async (staff: Staff, month: string) => {
  const [loaded, requests, payouts] = await Promise.all([
    loadPot(month),
    getPointRequests({ month, staffId: staff.id }),
    getPotPayouts(month, staff.id),
  ]);
  return loaded && { ...loaded, requests, payout: payouts[0] };
};

/** Dashboard: the pot and one salesperson's share of it. Only pass the viewer, or anyone when the viewer is an admin. */
export async function MyPotCard({ staff, month, canRequest }: { staff: Staff; month: string; canRequest: boolean }) {
  const mine = await orNull(loadMine(staff, month));
  if (!mine) return null;
  const { pot, requests } = mine;
  if (!pot) return <PointsStart startMonth={mine.startMonth} />;
  const { points, share } = myShare(pot, requests, mine.payout, staff.active);
  const count = (status: string) => requests.filter((r) => r.status === status).length;
  const waiting = pot.closed ? 0 : count("waiting");
  const declined = pot.closed ? 0 : count("declined");
  const notes = [waiting > 0 && `${waiting} waiting for approval`, declined > 0 && `${declined} declined`].filter(Boolean);

  return (
    <section className="card grid grid-cols-1 gap-6 border-primary/40 p-6 lg:grid-cols-2 lg:items-center lg:gap-10">
      <PotSize month={month} pot={pot} />
      <div className="space-y-4">
        <PointsBar mine={points} team={pot.teamPoints} name={canRequest ? "You" : staff.name} />
        <div className="border-t border-surface-border pt-4">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-sm text-on-surface-muted">{pot.closed ? "Paid share" : "Estimated share"}</span>
            <span className={`display text-3xl ${pot.closed ? "text-success" : "text-white"}`}>{money(share)}</span>
          </div>
          {!pot.closed && <p className="mt-1 text-xs text-on-surface-muted">Not in the commission total until the pot is closed</p>}
          {notes.length > 0 && <p className="mt-1 text-sm text-on-surface-muted">{notes.join(" · ")}</p>}
        </div>
        <div className="flex flex-wrap gap-3">
          {canRequest && <Link href="/points/new" className="btn-primary flex-1 whitespace-nowrap">Request a point</Link>}
          <Link href={`/points?month=${month}`} className="btn-secondary flex-1 whitespace-nowrap">See points</Link>
        </div>
      </div>
    </section>
  );
}

/** Store page: the pot, the team's points and what's waiting on an admin. */
export async function TeamPotCard({ month }: { month: string }) {
  const [loaded, waiting] = await Promise.all([orNull(loadPot(month)), orNull(getWaitingPointCount())]);
  if (!loaded) return null;
  const { pot } = loaded;
  if (!pot) return <PointsStart startMonth={loaded.startMonth} />;
  return (
    <section className="card grid grid-cols-1 gap-6 border-primary/40 p-6 lg:grid-cols-2 lg:items-center lg:gap-10">
      <PotSize month={month} pot={pot} />
      <div className="space-y-4">
        <dl className="space-y-2 text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-on-surface-muted">Team points approved</dt>
            <dd className="font-bold text-white">{pot.teamPoints}</dd>
          </div>
          {waiting !== null && (
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-on-surface-muted">Waiting for approval, all months</dt>
              <dd className={`font-bold ${waiting > 0 ? "text-primary" : "text-white"}`}>{waiting}</dd>
            </div>
          )}
        </dl>
        <Link href={`/points?month=${month}`} className="btn-primary w-full">Review points</Link>
      </div>
    </section>
  );
}

function PointsBar({ mine, team, name }: { mine: number; team: number; name: string }) {
  return (
    <div>
      <div aria-hidden="true" className="flex h-4 gap-1 overflow-hidden rounded">
        {team === 0 ? (
          <span className="flex-1 bg-surface-border" />
        ) : team <= MAX_BLOCKS ? (
          Array.from({ length: team }, (_, i) => <span key={i} className={`flex-1 rounded-sm ${i < mine ? "bg-primary" : "bg-surface-border"}`} />)
        ) : (
          <>
            {mine > 0 && <span className="bg-primary" style={{ flexGrow: mine }} />}
            {mine < team && <span className="bg-surface-border" style={{ flexGrow: team - mine }} />}
          </>
        )}
      </div>
      <p className="mt-2 flex justify-between gap-3 text-sm">
        <span className="min-w-0 truncate font-bold text-primary">{name}: {mine} {mine === 1 ? "point" : "points"}</span>
        <span className="shrink-0 text-on-surface-muted">Team: {team}</span>
      </p>
    </div>
  );
}
