import Link from "next/link";
import { StatTile } from "@/components/stat-tile";
import { estimateShare } from "@/lib/commission/pot";
import { getPointItems, getPointRequests, getPotPayouts, type PotSummary, type Staff } from "@/lib/data";
import { money, shortDate } from "@/lib/format";
import type { PointRequest, PointStatus } from "@/lib/points/request";

const GROUPS: { status: PointStatus; label: string }[] = [
  { status: "waiting", label: "Waiting" },
  { status: "declined", label: "Declined" },
  { status: "approved", label: "Approved" },
];

type Props = {
  /** Whose points to show: always viewer.me, since view-as reads run as the admin */
  me: Staff;
  month: string;
  pot: PotSummary;
  canRequest: boolean;
};

/** One salesperson's points, share and requests for a month. */
export async function MyPoints({ me, month, pot, canRequest }: Props) {
  const [items, requests, payouts] = await Promise.all([
    getPointItems(),
    getPointRequests({ month, staffId: me.id }),
    pot.closed ? getPotPayouts(month, me.id) : [],
  ]);
  const itemNames = new Map(items.map((i) => [i.id, i.name]));
  // Someone inactive has no share, and the team total already leaves them out
  const approved = me.active ? requests.filter((r) => r.status === "approved").length : 0;
  const points = pot.closed ? (payouts[0]?.points ?? 0) : approved;
  const share = pot.closed ? (payouts[0]?.amount ?? 0) : estimateShare(pot.pot, points, pot.teamPoints);

  return (
    <section className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <StatTile label="Your points" value={`${points} of ${pot.teamPoints}`} detail="Approved points, yours and the team's" />
        <StatTile
          label={pot.closed ? "Paid share" : "Estimated share"}
          value={money(share)}
          tone={pot.closed ? "success" : "primary"}
          detail={pot.closed ? undefined : "Not in your commission total yet — it can go up or down as others earn points."}
        />
      </div>
      {canRequest && (
        <Link href="/points/new" className="btn-primary w-full sm:w-auto">Request a point</Link>
      )}
      {requests.length === 0 && <p className="card p-6 text-sm text-on-surface-muted">No requests for this month.</p>}
      {GROUPS.map(({ status, label }) => {
        const group = requests.filter((r) => r.status === status);
        if (group.length === 0) return null;
        return (
          <div key={status} className="space-y-2">
            <h2 className="eyebrow">{label} ({group.length})</h2>
            <ul className="card divide-y divide-surface-border overflow-hidden">
              {group.map((r) => (
                <li key={r.id}>
                  <RequestRow request={r} itemName={itemNames.get(r.itemId) ?? r.itemId} canFix={canRequest && !pot.closed} />
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

function RequestRow({ request: r, itemName, canFix }: { request: PointRequest; itemName: string; canFix: boolean }) {
  return (
    <Link href={`/points/${r.id}`} className="block min-h-11 px-5 py-3 hover:bg-surface-card-hover">
      <span className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 font-bold text-white">{itemName}</span>
        <span className="shrink-0 text-sm text-on-surface-muted">{shortDate(r.workDate)}</span>
      </span>
      {r.status === "declined" && (
        <>
          <span className="mt-1 block break-words text-sm text-danger">{r.declineReason}</span>
          {canFix && <span className="mt-1 block text-sm font-bold text-primary">Fix and resubmit</span>}
        </>
      )}
    </Link>
  );
}
