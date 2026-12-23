"use client";

import { createContext, useContext, useState, useTransition } from "react";
import type { ActionState } from "@/app/(app)/admin/actions";
import { money } from "@/lib/format";
import { monthLabel } from "@/lib/months";
import type { CloseFigures } from "@/lib/points/pot-review";
import { closePot, reopenPot } from "./actions";
import { ADMIN_UNSURE, keepForm } from "./keep-form";

const CLEAR_FIRST = "Clear the waiting requests first";

const SetErrorContext = createContext<((error: string | undefined) => void) | null>(null);

/**
 * Wraps ClosePot or ReopenPot and shows why one was refused. If another admin got there first, the refresh swaps
 * one for the other, so the message has to live out here. Key it by month.
 */
export function PotControls({ children }: { children: React.ReactNode }) {
  const [error, setError] = useState<string>();
  return (
    <SetErrorContext value={setError}>
      {children}
      {/* ClosePot says CLEAR_FIRST itself, for as long as it's true */}
      {error && error !== CLEAR_FIRST && (
        <p role="alert" className="rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger">{error}</p>
      )}
    </SetErrorContext>
  );
}

const usePotAction = () => {
  const setError = useContext(SetErrorContext);
  if (!setError) throw new Error("Pot controls must be inside PotControls");
  const [pending, start] = useTransition();
  const run = (action: () => Promise<ActionState>) => {
    setError(undefined);
    start(async () => {
      const res = await keepForm(action, ADMIN_UNSURE);
      setError(res?.error);
    });
  };
  return { pending, run };
};

type Props = {
  month: string;
  /** Both what's shown and what's submitted, so the two can't differ */
  figures: CloseFigures;
  names: Record<string, string>;
  /** Names of inactive people with approved or waiting requests */
  notIncluded: string[];
  hasWaiting: boolean;
};

/** The final review before a finished month's pot becomes spiffs. */
export function ClosePot({ month, figures, names, notIncluded, hasWaiting }: Props) {
  const { pending, run } = usePotAction();
  const { cars, per_car, payouts } = figures;
  const nobodyPaid = payouts.every((p) => p.amount === 0);

  const close = () => {
    const formData = new FormData();
    formData.set("month", month);
    formData.set("figures", JSON.stringify(figures));
    run(() => closePot({}, formData));
  };

  return (
    <div className="card space-y-4 p-6">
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
        <button type="button" onClick={close} disabled={pending || hasWaiting} className="btn-primary">
          {pending ? "Closing…" : nobodyPaid ? "Close pot — nobody is paid" : "Close pot and add spiffs"}
        </button>
        {hasWaiting && <p role="alert" className="text-sm text-danger">{CLEAR_FIRST}</p>}
      </div>
    </div>
  );
}

export function ReopenPot({ month }: { month: string }) {
  const { pending, run } = usePotAction();

  const reopen = () => {
    const warning =
      `This removes everyone's pot payout for ${monthLabel(month).split(" ")[0]} until you close it again. ` +
      "Anyone made inactive since then will lose their share unless you reactivate them first.";
    if (!confirm(warning)) return;
    run(() => reopenPot(month));
  };

  return (
    <button type="button" onClick={reopen} disabled={pending} className="btn-danger">{pending ? "Reopening…" : "Reopen pot"}</button>
  );
}
