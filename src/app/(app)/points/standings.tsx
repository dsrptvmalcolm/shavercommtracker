import Link from "next/link";
import { getPotPayouts, getStoreUnits, type PotClose, type PotSummary, type Staff } from "@/lib/data";
import { money, shortDate } from "@/lib/format";
import { APP_TIMEZONE, isClosed } from "@/lib/months";
import { closedPotRows, closeFigures, notIncludedIds, openPotRows, potIfClosedNow, waitingQueue, type PotRow } from "@/lib/points/pot-review";
import type { PointItem, PointRequest } from "@/lib/points/request";
import { DecideControls, DecideList } from "./decide-controls";
import { ClosePot, PotControls, ReopenPot } from "./pot-controls";

const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });

const closedWhen = (iso: string): string =>
  new Date(iso).toLocaleString("en-US", { timeZone: APP_TIMEZONE, month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

type Props = {
  month: string;
  pot: PotSummary;
  /** Everyone's, from every month */
  requests: PointRequest[];
  staff: Staff[];
  items: PointItem[];
  closes: PotClose[];
};

/** Everyone's points and payouts for a month, and closing or reopening its pot. Admins only. */
export async function Standings({ month, pot, requests: allRequests, staff, items, closes }: Props) {
  const requests = allRequests.filter((r) => r.month === month);
  const active = new Set(staff.filter((s) => s.active).map((s) => s.id));
  const names = new Map(staff.map((s) => [s.id, s.name]));
  const close = closes.find((c) => c.month === month);
  // A closed pot shows what was stored, never a recalculation
  const rows = close ? closedPotRows(await getPotPayouts(month), requests) : openPotRows(pot.pot, requests, active);
  const included = close ? new Set(rows.map((r) => r.staffId)) : active;
  const notIncluded = notIncludedIds(requests, included).map((id) => names.get(id) ?? "Unknown");
  // Locked once the pot closes
  const canDecline = close ? [] : requests.filter((r) => r.status === "approved" && active.has(r.staffId));

  return (
    <section aria-labelledby="standings" className="space-y-3">
      <h2 id="standings" className="eyebrow">Standings</h2>
      <DecideList ids={canDecline.map((r) => r.id)}>
        <StandingsTable rows={rows} names={names} items={items} closed={!!close} />
        {notIncluded.length > 0 && <p className="text-sm text-on-surface-muted">Not included (inactive): {notIncluded.join(", ")}</p>}
        {canDecline.length > 0 && <ApprovedRequests rows={rows} requests={canDecline} names={names} items={items} />}
      </DecideList>
      <PotControls key={month}>
        {close ? (
          <ClosedPot close={close} liveCars={await getStoreUnits(month)} closedBy={close.closedBy ? names.get(close.closedBy) : undefined} />
        ) : (
          // The page only shows standings from the first points month on
          isClosed(month) && (
            <ClosePot
              month={month}
              figures={closeFigures(pot, rows)}
              names={Object.fromEntries(names)}
              notIncluded={notIncluded}
              hasWaiting={waitingQueue(requests, active, new Set()).length > 0}
            />
          )
        )}
      </PotControls>
    </section>
  );
}

function StandingsTable({ rows, names, items, closed }: { rows: PotRow[]; names: Map<string, string>; items: PointItem[]; closed: boolean }) {
  if (rows.length === 0) return <p className="card p-6 text-sm text-on-surface-muted">No approved points for this month.</p>;
  const teamPoints = rows.reduce((t, r) => t + r.points, 0);
  return (
    <>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="table-head">
            <tr>
              <th className="px-2 py-3 sm:px-4">Person</th>
              {items.map((i) => (
                <th key={i.id} className="hidden px-4 py-3 text-right sm:table-cell">{i.name}</th>
              ))}
              <th className="px-2 py-3 text-right sm:px-4">Points</th>
              <th className="px-2 py-3 text-right sm:px-4">Share</th>
              <th className="px-2 py-3 text-right sm:px-4">{closed ? "Paid" : "Est. payout"}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.staffId} className="border-b border-surface-border last:border-b-0">
                <td className="px-2 py-3 font-bold text-white sm:px-4">{names.get(r.staffId) ?? "Unknown"}</td>
                {items.map((i) => (
                  <td key={i.id} className="hidden px-4 py-3 text-right font-mono sm:table-cell">{r.byItem[i.id] ?? 0}</td>
                ))}
                <td className="px-2 py-3 text-right font-mono sm:px-4">{r.points}</td>
                <td className="px-2 py-3 text-right font-mono sm:px-4">{percent.format(r.points / teamPoints)}</td>
                <td className="px-2 py-3 text-right font-mono sm:px-4">{money(r.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!closed && <p className="text-sm text-on-surface-muted">Payouts are estimated until the pot is closed.</p>}
    </>
  );
}

/** Each person's approved requests, so an approval can be reversed. */
function ApprovedRequests({ rows, requests, names, items }: { rows: PotRow[]; requests: PointRequest[]; names: Map<string, string>; items: PointItem[] }) {
  const itemNames = new Map(items.map((i) => [i.id, i.name]));
  return (
    <div className="card divide-y divide-surface-border">
      {rows.map(({ staffId, points }) => {
        const name = names.get(staffId) ?? "Unknown";
        return (
          <details key={staffId}>
            <summary className="min-h-11 cursor-pointer px-5 py-3 text-sm font-bold text-white">
              {name} — {points} approved
            </summary>
            <ul className="divide-y divide-surface-border border-t border-surface-border">
              {requests.filter((r) => r.staffId === staffId).map((r) => {
                const itemName = itemNames.get(r.itemId) ?? r.itemId;
                return (
                  <li key={r.id} className="space-y-2 px-5 py-3">
                    <Link href={`/points/${r.id}`} className="flex min-h-11 items-center justify-between gap-3 text-sm hover:underline">
                      <span className="min-w-0 text-primary">{itemName}</span>
                      <span className="shrink-0 text-on-surface-muted">{shortDate(r.workDate)}</span>
                    </Link>
                    <DecideControls key={r.updatedAt} id={r.id} updatedAt={r.updatedAt} label={`${name} — ${itemName}`} approved />
                  </li>
                );
              })}
            </ul>
          </details>
        );
      })}
    </div>
  );
}

function ClosedPot({ close, liveCars, closedBy }: { close: PotClose; liveCars: number; closedBy?: string }) {
  const potNow = potIfClosedNow(close, liveCars);
  return (
    <div className="card space-y-4 p-6">
      <div>
        <h2 className="display text-xl text-white">Pot closed</h2>
        <p className="mt-1 text-sm text-on-surface-muted">
          {closedBy ? `By ${closedBy}, ` : ""}{closedWhen(close.closedAt)}
        </p>
      </div>
      <p className="text-sm">
        {close.cars} {close.cars === 1 ? "car" : "cars"} × {money(close.perCar)} = {money(close.pot)}, split over {close.teamPoints}{" "}
        {close.teamPoints === 1 ? "point" : "points"}
      </p>
      {potNow !== null && (
        <p className="rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger">
          Deals changed since closing — the pot would now be {money(potNow)} (was {money(close.pot)})
        </p>
      )}
      <ReopenPot month={close.month} />
    </div>
  );
}
