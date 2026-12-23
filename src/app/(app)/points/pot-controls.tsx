"use client";

import { useActionState, useState, useTransition } from "react";
import type { ActionState } from "@/app/(app)/admin/actions";
import { money } from "@/lib/format";
import { monthLabel } from "@/lib/months";
import type { CloseFigures } from "@/lib/points/pot-review";
import { closePot, reopenPot } from "./actions";
import { ADMIN_UNSURE, keepForm } from "./keep-form";

const CLEAR_FIRST = "Clear the waiting requests first";

type Props = {
  month: string;
  /** Both what's shown and what's submitted, so the two can't differ */
  figures: CloseFigures;
  names: Record<string, string>;
  /** Names of inactive people with approved points */
  notIncluded: string[];
  hasWaiting: boolean;
};

/** The final review before a finished month's pot becomes spiffs. */
export function ClosePot({ month, figures, names, notIncluded, hasWaiting }: Props) {
  const [state, close, pending] = useActionState<ActionState, FormData>(
    (prev, formData) => keepForm(() => closePot(prev, formData), ADMIN_UNSURE),
    {},
  );
  const { cars, per_car, payouts } = figures;
  const nobodyPaid = payouts.every((p) => p.amount === 0);
  // The database refuses with the same words, which would linger after the queue is cleared
  const message = hasWaiting ? CLEAR_FIRST : state.error === CLEAR_FIRST ? undefined : state.error;

  return (
    <form action={close} className="card space-y-4 p-6">
      <input type="hidden" name="month" value={month} />
      <input type="hidden" name="figures" value={JSON.stringify(figures)} />
      <h2 className="display text-xl text-white">Close the {monthLabel(month)} pot</h2>
      <p className="text-sm">
        {cars} {cars === 1 ? "car" : "cars"} × {money(per_car)} = <strong className="text-primary">{money(cars * per_car)}</strong>
      </p>
      {payouts.length > 0 && (
        <ul className="divide-y divide-surface-border border-y border-surface-border text-sm">
          {payouts.map((p) => (
            <li key={p.staff_id} className="flex items-baseline justify-between gap-3 py-2">
              <span className="min-w-0 break-words">
                {names[p.staff_id]} <span className="text-on-surface-muted">— {p.points} {p.points === 1 ? "point" : "points"}</span>
              </span>
              <span className="shrink-0 font-mono">{money(p.amount)}</span>
            </li>
          ))}
        </ul>
      )}
      {nobodyPaid && (
        <p className="text-sm">
          {payouts.length === 0 ? "No one has approved points" : "The pot is empty"}, so nobody is paid. Nothing carries over to the next month.
        </p>
      )}
      {notIncluded.length > 0 && <p className="text-sm text-on-surface-muted">Not included (inactive): {notIncluded.join(", ")}</p>}
      <p className="text-sm text-on-surface-muted">
        Anyone who should be paid but has been made inactive needs to be reactivated before you close.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending || hasWaiting} className="btn-primary">
          {pending ? "Closing…" : nobodyPaid ? "Close pot — nobody is paid" : "Close pot and add spiffs"}
        </button>
        {message && <p role="alert" className="text-sm text-danger">{message}</p>}
      </div>
    </form>
  );
}

export function ReopenPot({ month }: { month: string }) {
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  const reopen = () => {
    if (!confirm(`This removes everyone's pot payout for ${monthLabel(month).split(" ")[0]} until you close it again.`)) return;
    start(async () => {
      const res = await keepForm(() => reopenPot(month), ADMIN_UNSURE);
      setError(res?.error);
    });
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" onClick={reopen} disabled={pending} className="btn-danger">{pending ? "Reopening…" : "Reopen pot"}</button>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );
}
