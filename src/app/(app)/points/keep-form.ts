import { unstable_rethrow } from "next/navigation";
import type { ActionState } from "@/app/(app)/admin/actions";

/** A dropped connection rejects the action, which would replace the whole page with an error. Returns `unsure` instead. */
export const keepForm = async (run: () => Promise<ActionState>, unsure: string): Promise<ActionState> => {
  try {
    return await run();
  } catch (err) {
    unstable_rethrow(err); // redirects
    return { error: unsure };
  }
};

export const ADMIN_UNSURE = "We couldn't tell if that went through — reload the page before trying again";
