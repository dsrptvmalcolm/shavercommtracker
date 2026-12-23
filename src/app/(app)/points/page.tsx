import { redirect } from "next/navigation";
import { MonthNav } from "@/components/month-nav";
import {
  getAllStaff,
  getPointItems,
  getPointRequests,
  getPointsStartMonth,
  getPotCloses,
  getPotSummary,
  getViewer,
  isPorterOnly,
} from "@/lib/data";
import { money, money0 } from "@/lib/format";
import { currentMonth, isMonth, monthLabel, shiftMonth } from "@/lib/months";
import { MyPoints } from "./my-points";
import { PointsStart } from "./points-start";
import { Queue } from "./queue";
import { Standings } from "./standings";

const dollars = (n: number) => (Number.isInteger(n) ? money0(n) : money(n));

/** Everyone's requests, across all months: the queue spans months, and a reused link can be in any of them. */
const getAdminData = async () => {
  const [requests, staff, items, closes] = await Promise.all([getPointRequests({}), getAllStaff(), getPointItems(), getPotCloses()]);
  return { requests, staff, items, closes };
};

export default async function PointsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const [viewer, sp] = await Promise.all([getViewer(), searchParams]);
  if (!viewer) redirect("/login");
  if (isPorterOnly(viewer.me)) redirect("/inventory");
  const { me, impersonating } = viewer;
  // shiftMonth(m, 0) differs from m for a month like 2027-13, which the database refuses
  const month = isMonth(sp.month) && shiftMonth(sp.month, 0) === sp.month ? sp.month : currentMonth();
  const startMonth = await getPointsStartMonth();
  const [pot, admin] = await Promise.all([
    month < startMonth ? null : getPotSummary(month),
    me.is_admin && !impersonating ? getAdminData() : null,
  ]);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="display text-4xl text-white lg:text-5xl">Points</h1>
        <MonthNav month={month} basePath="/points" />
      </div>
      {admin && <Queue month={month} {...admin} />}
      {pot ? (
        <>
          <div className="card p-6">
            <div className="flex items-start justify-between gap-3">
              <h2 className="eyebrow">{monthLabel(month).split(" ")[0]} pot</h2>
              {pot.closed && <span className="chip bg-surface-subtle text-on-surface-muted">Pot closed</span>}
            </div>
            <p className="display mt-2 text-5xl text-primary">{dollars(pot.pot)}</p>
            <p className="mt-2 text-sm text-on-surface-muted">
              {pot.cars} {pot.cars === 1 ? "car" : "cars"} sold × {dollars(pot.perCar)} each
            </p>
          </div>
          {admin && <Standings key={month} month={month} pot={pot} {...admin} />}
          {me.is_salesperson && (
            <MyPoints me={me} month={month} pot={pot} canRequest={!impersonating && currentMonth() >= startMonth} />
          )}
        </>
      ) : (
        <PointsStart startMonth={startMonth} />
      )}
    </>
  );
}
