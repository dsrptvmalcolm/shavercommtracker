"use client";

import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { type FormEvent, startTransition, useActionState, useState, useTransition } from "react";
import type { ActionState } from "@/app/(app)/admin/actions";
import type { PointItem, PointRequest } from "@/lib/points/request";
import { savePointRequest, withdrawPointRequest } from "./actions";
import { PhotoField } from "./photo-field";

const UNSURE = "We couldn't tell if that went through — check your points before trying again";

/** A dropped connection rejects the action, which would replace the whole form with an error page. */
const keepForm = async (run: () => Promise<ActionState>): Promise<ActionState> => {
  try {
    return await run();
  } catch (err) {
    unstable_rethrow(err); // redirects after a successful save
    return { error: UNSURE };
  }
};

type Props = {
  items: PointItem[];
  /** Set when fixing a waiting or declined request */
  request?: PointRequest;
  /** Signed link to the request's photo; missing when the file is gone */
  photoUrl?: string;
  today: string;
  /** First day points count */
  minDate: string;
};

export function RequestForm({ items, request, photoUrl, today, minDate }: Props) {
  const [state, save, saving] = useActionState<ActionState, FormData>(
    (prev, formData) => keepForm(() => savePointRequest(prev, formData)),
    {},
  );
  const [withdrawing, startWithdraw] = useTransition();
  const [withdrawError, setWithdrawError] = useState<string>();
  const [uploading, setUploading] = useState(false);
  const [itemId, setItemId] = useState(request?.itemId ?? "");
  const item = items.find((i) => i.id === itemId);
  const busy = saving || withdrawing;
  const error = withdrawError ?? state.error;

  // Submitted by hand because React clears a form after its `action` runs, even when the save failed
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    setWithdrawError(undefined);
    startTransition(() => save(formData));
  };

  const onWithdraw = () => {
    if (!request || !confirm("Withdraw this request? This can't be undone.")) return;
    startWithdraw(async () => {
      const res = await keepForm(() => withdrawPointRequest(request.id));
      setWithdrawError(res?.error);
    });
  };

  return (
    <form action={save} onSubmit={onSubmit} className="space-y-6">
      {request && <input type="hidden" name="id" value={request.id} />}
      <fieldset className="card grid gap-4 p-6 sm:grid-cols-2">
        <legend className="sr-only">Point request</legend>
        <div>
          <label htmlFor="item_id" className="field-label">What did you do?</label>
          <select id="item_id" name="item_id" required value={itemId} onChange={(e) => setItemId(e.target.value)} className="input">
            <option value="">Select…</option>
            {items.map((i) => (
              <option key={i.id} value={i.id}>{i.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="work_date" className="field-label">Work date</label>
          <input id="work_date" name="work_date" type="date" required defaultValue={request?.workDate ?? today} min={minDate} max={today} className="input" />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="note" className="field-label">Note</label>
          <textarea id="note" name="note" rows={3} required maxLength={500} defaultValue={request?.note} className="input" />
        </div>
        {item && (
          <p className="text-sm text-on-surface-muted sm:col-span-2">
            {item.needsEvidence ? "Add a link or a photo so an admin can check it." : "Your note is enough — a link or photo is optional."}
          </p>
        )}
        <div className="sm:col-span-2">
          <label htmlFor="link" className="field-label">Link</label>
          {/* Not type="url": that refuses links typed without https:// */}
          <input id="link" name="link" type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} enterKeyHint="done" defaultValue={request?.link ?? ""} placeholder="facebook.com/…" className="input" />
        </div>
        <div className="sm:col-span-2">
          <PhotoField initial={request?.photoPath ? { path: request.photoPath, url: photoUrl } : undefined} onUploading={setUploading} />
        </div>
      </fieldset>

      {error && <p role="alert" className="rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger">{error}</p>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={busy || uploading} className="btn-primary">
            {saving ? "Sending…" : request?.status === "declined" ? "Resubmit" : request ? "Save changes" : "Send request"}
          </button>
          <Link href={request ? `/points?month=${request.month}` : "/points"} className="btn-secondary">Cancel</Link>
        </div>
        {request?.status === "waiting" && (
          <button type="button" onClick={onWithdraw} disabled={busy} className="btn-danger">
            {withdrawing ? "Withdrawing…" : "Withdraw"}
          </button>
        )}
      </div>
    </form>
  );
}
