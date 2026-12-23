import { redirect } from "next/navigation";
import { getPointItems, getPointsStartMonth, getViewer, isPorterOnly } from "@/lib/data";
import { currentMonth, todayIso } from "@/lib/months";
import { PointsStart } from "../points-start";
import { RequestForm } from "../request-form";

export default async function NewPointRequestPage() {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  if (isPorterOnly(viewer.me)) redirect("/inventory");
  // Viewing as someone is read only, and only salespeople earn points
  if (viewer.impersonating || !viewer.me.is_salesperson) redirect("/points");
  const [items, startMonth] = await Promise.all([getPointItems(), getPointsStartMonth()]);
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <p className="eyebrow text-primary">New request</p>
        <h1 className="display text-4xl text-white">Request a point</h1>
      </div>
      {currentMonth() < startMonth ? (
        <PointsStart startMonth={startMonth} />
      ) : (
        <RequestForm items={items} today={todayIso()} minDate={`${startMonth}-01`} />
      )}
    </div>
  );
}
