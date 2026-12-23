import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getAllStaff, getPhotoUrls, getPointItems, getPointRequest, getPointsStartMonth, getPotSummary, getViewer, isPorterOnly } from "@/lib/data";
import { shortDate } from "@/lib/format";
import { todayIso } from "@/lib/months";
import type { PointRequest } from "@/lib/points/request";
import { RequestForm } from "../request-form";

const STATUS = { waiting: "Waiting", approved: "Approved", declined: "Declined" } as const;

/** The photo's signed link. A storage problem must not take down the request. */
const photoUrlFor = async (path: string | null): Promise<string | undefined> => {
  if (!path) return undefined;
  try {
    return (await getPhotoUrls([path])).get(path);
  } catch (err) {
    console.error("point photo link failed:", (err as Error).message);
    return undefined;
  }
};

export default async function PointRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, viewer] = await Promise.all([params, getViewer()]);
  if (!viewer) redirect("/login");
  const { me, impersonating } = viewer;
  if (isPorterOnly(me)) redirect("/inventory");
  // getPointRequest returns null unless me owns it or is an admin
  const request = z.uuid().safeParse(id).success ? await getPointRequest(id) : null;
  if (!request) notFound();

  const mine = request.staffId === me.id;
  const [items, startMonth, pot, photoUrl, staff] = await Promise.all([
    getPointItems(),
    getPointsStartMonth(),
    getPotSummary(request.month),
    photoUrlFor(request.photoPath),
    mine ? [] : getAllStaff(),
  ]);
  const canEdit = mine && me.is_salesperson && !impersonating && request.status !== "approved" && !pot.closed;
  const itemName = items.find((i) => i.id === request.itemId)?.name ?? request.itemId;
  const owner = mine ? "Your request" : (staff.find((s) => s.id === request.staffId)?.name ?? "Request");

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <p className="eyebrow text-primary">{owner} — {STATUS[request.status]}</p>
        <h1 className="display text-4xl text-white">{canEdit && request.status === "declined" ? "Fix and resubmit" : itemName}</h1>
      </div>
      {request.status === "declined" && (
        <div className="rounded-md border border-danger/40 bg-danger/10 p-4">
          <p className="eyebrow">Why it was declined</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm text-danger">{request.declineReason}</p>
        </div>
      )}
      {canEdit ? (
        // Keyed so a newer version of the request refills the form
        <RequestForm key={request.updatedAt} items={items} request={request} photoUrl={photoUrl} today={todayIso()} minDate={`${startMonth}-01`} />
      ) : (
        <>
          <RequestDetails request={request} photoUrl={photoUrl} />
          <Link href={`/points?month=${request.month}`} className="btn-secondary">Back to points</Link>
        </>
      )}
    </div>
  );
}

function RequestDetails({ request: r, photoUrl }: { request: PointRequest; photoUrl?: string }) {
  return (
    <dl className="card space-y-4 p-6 text-sm">
      <div>
        <dt className="field-label">Work date</dt>
        <dd>{shortDate(r.workDate)}</dd>
      </div>
      <div>
        <dt className="field-label">Note</dt>
        <dd className="whitespace-pre-wrap break-words">{r.note}</dd>
      </div>
      {r.link && (
        <div>
          <dt className="field-label">Link</dt>
          <dd>
            <a href={r.link} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 max-w-full items-center text-primary hover:underline">
              <span className="min-w-0 break-all">{r.link}</span>
            </a>
          </dd>
        </div>
      )}
      {r.photoPath && (
        <div>
          <dt className="field-label">Photo</dt>
          <dd>
            {photoUrl ? (
              <a href={photoUrl} target="_blank" rel="noopener noreferrer" className="inline-block">
                {/* eslint-disable-next-line @next/next/no-img-element -- private signed link that expires */}
                <img src={photoUrl} alt="Photo for this request" className="max-h-96 max-w-full rounded-md object-contain" />
              </a>
            ) : (
              <span className="text-on-surface-muted">Photo missing</span>
            )}
          </dd>
        </div>
      )}
    </dl>
  );
}
