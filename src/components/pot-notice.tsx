import Link from "next/link";
import { isPotPending } from "@/lib/data";

/** Shown on pay screens while a finished month's points pot is still open. */
export async function PotNotice({ month, admin }: { month: string; admin: boolean }) {
  // The notice is a nicety: a failed read must never take down the page
  const pending = await isPotPending(month).catch((err: unknown) => {
    console.error("pot notice failed:", (err as Error).message);
    return false;
  });
  if (!pending) return null;
  return (
    <Link href={`/points?month=${month}`} className="card flex min-h-11 flex-wrap items-center gap-x-2 border-primary/40 px-4 py-3 text-sm hover:border-primary">
      <span className="font-bold text-primary">Points pot not closed yet</span>
      {admin && <span className="text-on-surface-muted">Close it before you run pay.</span>}
      <span aria-hidden="true" className="text-primary">→</span>
    </Link>
  );
}
