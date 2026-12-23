"use client";

import { createContext, type FormEvent, useContext, useState, useTransition } from "react";
import { decidePoint } from "./actions";
import { ADMIN_UNSURE, keepForm } from "./keep-form";

type Problem = { label: string; message: string };
/** By request id, so one refusal never hides another */
type Problems = Record<string, Problem>;

const ProblemContext = createContext<{
  problems: Problems;
  setProblem: (id: string, problem: Problem | null) => void;
} | null>(null);

/**
 * Wraps a list of requests with DecideControls. A refused decision refreshes the list, which can remove the
 * request itself (withdrawn, or decided by someone else), so its message moves to the top of the list.
 */
export function DecideList({ ids, children }: { ids: string[]; children: React.ReactNode }) {
  const [problems, setProblems] = useState<Problems>({});
  const setProblem = (id: string, problem: Problem | null) =>
    setProblems((prev) => {
      const others = Object.fromEntries(Object.entries(prev).filter(([key]) => key !== id));
      return problem ? { ...others, [id]: problem } : others;
    });
  return (
    <ProblemContext value={{ problems, setProblem }}>
      {Object.entries(problems).filter(([id]) => !ids.includes(id)).map(([id, { label, message }]) => (
        <p key={id} role="alert" className="rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger">
          {label}: {message}
        </p>
      ))}
      {children}
    </ProblemContext>
  );
}

type Props = {
  id: string;
  /** The database's exact string: never round-trip it through a Date */
  updatedAt: string;
  /** Who and what, for messages and screen readers */
  label: string;
  /** Approved requests can only be declined */
  approved?: boolean;
};

/** Approve in one tap; Decline asks for a reason first. */
export function DecideControls({ id, updatedAt, label, approved = false }: Props) {
  const context = useContext(ProblemContext);
  if (!context) throw new Error("DecideControls must be inside DecideList");
  const { problems, setProblem } = context;
  const problem = problems[id];
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();

  const decide = (approve: boolean) => {
    setProblem(id, null);
    start(async () => {
      const res = await keepForm(() => decidePoint(id, approve, updatedAt, approve ? undefined : reason), ADMIN_UNSURE);
      if (res?.error) setProblem(id, { label, message: res.error });
    });
  };

  const onDecline = (e: FormEvent) => {
    e.preventDefault();
    decide(false);
  };

  return (
    <div className="space-y-3">
      {declining ? (
        <form onSubmit={onDecline} className="space-y-3">
          <div>
            <label htmlFor={`reason-${id}`} className="field-label">Why is it declined?</label>
            <input
              id={`reason-${id}`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              maxLength={500}
              autoFocus
              autoComplete="off"
              enterKeyHint="done"
              className="input"
            />
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={pending} className="btn-danger">{pending ? "Declining…" : "Decline"}</button>
            <button type="button" disabled={pending} onClick={() => setDeclining(false)} className="btn-secondary">Cancel</button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-3">
          {!approved && (
            <button type="button" disabled={pending} onClick={() => decide(true)} aria-label={`Approve ${label}`} className="btn-primary">
              {pending ? "Approving…" : "Approve"}
            </button>
          )}
          <button type="button" disabled={pending} onClick={() => setDeclining(true)} aria-label={`Decline ${label}`} className="btn-danger">
            Decline
          </button>
        </div>
      )}
      {problem && <p role="alert" className="text-sm text-danger">{problem.message}</p>}
    </div>
  );
}
