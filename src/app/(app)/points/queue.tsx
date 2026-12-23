import { getPhotoUrls, type PotClose, type Staff } from "@/lib/data";
import { shortDate } from "@/lib/format";
import { monthLabel } from "@/lib/months";
import { waitingQueue } from "@/lib/points/pot-review";
import { approvedCount, duplicateLinkIds, linkHost, type PointItem, type PointRequest } from "@/lib/points/request";
import { DecideControls, DecideList } from "./decide-controls";

/** Null when storage can't be reached, which must not take down the queue. */
const signPhotos = async (paths: string[]): Promise<Map<string, string> | null> => {
  try {
    return await getPhotoUrls(paths);
  } catch (err) {
    console.error("point photo links failed:", (err as Error).message);
    return null;
  }
};

type Props = {
  /** The page's month; requests from other months say which one they're for */
  month: string;
  /** Everyone's, from every month, oldest first */
  requests: PointRequest[];
  staff: Staff[];
  items: PointItem[];
  closes: PotClose[];
};

/** Requests waiting on an admin, in every month whose pot isn't closed. */
export async function Queue({ month, requests, staff, items, closes }: Props) {
  const active = new Set(staff.filter((s) => s.active).map((s) => s.id));
  const waiting = waitingQueue(requests, active, new Set(closes.map((c) => c.month)));
  const photos = await signPhotos(waiting.flatMap((r) => (r.photoPath ? [r.photoPath] : [])));
  const names = new Map(staff.map((s) => [s.id, s.name]));
  const itemNames = new Map(items.map((i) => [i.id, i.name]));
  const reusedLinks = duplicateLinkIds(requests);

  return (
    <section aria-labelledby="waiting-requests" className="space-y-3">
      <h2 id="waiting-requests" className="eyebrow">Waiting for approval ({waiting.length})</h2>
      <DecideList ids={waiting.map((r) => r.id)}>
        {!photos && (
          <p role="alert" className="rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger">
            Photos couldn&apos;t be loaded — reload the page before you decide.
          </p>
        )}
        {waiting.length === 0 ? (
          <p className="card p-6 text-sm text-on-surface-muted">No requests waiting.</p>
        ) : (
          <ul className="card divide-y divide-surface-border">
            {waiting.map((r) => {
              const name = names.get(r.staffId) ?? "Unknown";
              const itemName = itemNames.get(r.itemId) ?? r.itemId;
              return (
                <li key={r.id} className="space-y-3 p-5">
                  <div>
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="min-w-0 break-words font-bold text-white">{name}</p>
                      <p className="shrink-0 text-sm text-on-surface-muted">{shortDate(r.workDate)}</p>
                    </div>
                    <p className="text-sm">{itemName}</p>
                    <p className="text-sm text-on-surface-muted">
                      {r.month !== month && <span className="font-bold text-primary">{monthLabel(r.month)} · </span>}
                      {approvedCount(requests, r.staffId, r.itemId, r.month)} approved this month
                    </p>
                  </div>
                  <p className="whitespace-pre-wrap break-words text-sm">{r.note}</p>
                  {r.link && <EvidenceLink link={r.link} reused={reusedLinks.has(r.id)} />}
                  {r.photoPath && <EvidencePhoto url={photos?.get(r.photoPath)} alt={`Photo from ${name}`} />}
                  <DecideControls id={r.id} updatedAt={r.updatedAt} label={`${name} — ${itemName}`} />
                </li>
              );
            })}
          </ul>
        )}
      </DecideList>
    </section>
  );
}

/** Always names the site the link really opens, so a disguised link stands out. */
function EvidenceLink({ link, reused }: { link: string; reused: boolean }) {
  const host = linkHost(link);
  return (
    <div className="text-sm">
      {host ? (
        <>
          <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 max-w-full items-center text-primary hover:underline">
            <span className="line-clamp-2 min-w-0 break-all">{link}</span>
          </a>
          <p className="break-all text-on-surface-muted">Opens <strong className="text-white">{host}</strong></p>
        </>
      ) : (
        <>
          <p className="break-all">{link}</p>
          <p className="text-danger">This link can&apos;t be opened</p>
        </>
      )}
      {reused && <p className="mt-1 font-bold text-danger">Same link used on another request</p>}
    </div>
  );
}

function EvidencePhoto({ url, alt }: { url?: string; alt: string }) {
  if (!url) return <p className="text-sm font-bold text-danger">Photo missing</p>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-block min-h-11 min-w-11">
      {/* eslint-disable-next-line @next/next/no-img-element -- private signed link that expires */}
      <img src={url} alt={alt} loading="lazy" className="max-h-80 max-w-full rounded-md object-contain" />
    </a>
  );
}
