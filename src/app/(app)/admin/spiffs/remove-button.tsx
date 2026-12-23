"use client";

import { useState, useTransition } from "react";
import { deleteAdjustment } from "../actions";

export function RemoveButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const remove = () =>
    start(async () => {
      setError(undefined);
      setError((await deleteAdjustment(id))?.error);
    });
  return (
    <div className="flex flex-col items-end">
      <button
        type="button"
        disabled={pending}
        onClick={() => confirm("Remove this spiff?") && remove()}
        className="inline-flex min-h-11 items-center px-2 text-xs font-bold uppercase tracking-wider text-danger hover:underline disabled:opacity-50"
      >
        {pending ? "Removing…" : "Remove"}
      </button>
      {error && <p role="alert" className="min-w-40 px-2 pb-2 text-xs text-danger">{error}</p>}
    </div>
  );
}
