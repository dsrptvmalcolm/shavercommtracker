"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionState } from "@/app/(app)/admin/actions";
import { assertNotImpersonating, getPointRequest, requireAdmin, requireMe } from "@/lib/data";
import { monthOf } from "@/lib/months";
import { closeFiguresSchema } from "@/lib/points/pot-review";
import { requestSchema } from "@/lib/points/request";
import { createClient } from "@/lib/supabase/server";

const SALES_ONLY = "Only salespeople can request points";
const NOT_FOUND = "Request not found";

/** Runs after the database call, which already succeeded, so a failure is only logged. */
const deletePhoto = async (path: string): Promise<void> => {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.storage.from("point-photos").remove([path]);
    // Storage reports a delete that access rules blocked as success with nothing removed
    if (error || data.length === 0) console.error("point photo delete failed:", error?.message ?? "nothing removed");
  } catch (err) {
    console.error("point photo delete failed:", (err as Error).message);
  }
};

/** Salespeople request a point, or fix one that's waiting or declined. `save_point_request` always saves for the caller. */
export async function savePointRequest(_: ActionState, formData: FormData): Promise<ActionState> {
  const me = await requireMe();
  const blocked = await assertNotImpersonating();
  if (blocked) return { error: blocked };
  if (!me.is_salesperson) return { error: SALES_ONLY };
  const parsed = requestSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form" };
  const { id, ...fields } = parsed.data;
  if (id && !z.uuid().safeParse(id).success) return { error: NOT_FOUND };

  const old = id ? await getPointRequest(id) : null;
  if (id && old?.staffId !== me.id) return { error: NOT_FOUND };

  const supabase = await createClient();
  const { error } = await supabase.rpc("save_point_request", { p: { ...fields, id: id || null } });
  if (error) return { error: error.message };
  if (old?.photoPath && old.photoPath !== fields.photo_path) await deletePhoto(old.photoPath);

  revalidatePath("/", "layout");
  redirect(`/points?month=${monthOf(fields.work_date)}`);
}

/** Salespeople remove their own waiting request. `withdraw_point_request` re-checks the owner and status. */
export async function withdrawPointRequest(id: string): Promise<ActionState> {
  const me = await requireMe();
  const blocked = await assertNotImpersonating();
  if (blocked) return { error: blocked };
  const parsed = z.uuid().safeParse(id);
  const request = parsed.success ? await getPointRequest(parsed.data) : null;
  if (!request || request.staffId !== me.id) return { error: NOT_FOUND };

  const supabase = await createClient();
  const { data: photoPath, error } = await supabase.rpc("withdraw_point_request", { p_id: request.id });
  if (error) return { error: error.message };
  if (photoPath) await deletePhoto(photoPath);

  revalidatePath("/", "layout");
  redirect(`/points?month=${request.month}`);
}

/** A one-time link the phone uploads its photo to, so photos skip Vercel's request size limit. */
export async function createPhotoUpload(): Promise<{ path: string; url: string } | { error: string }> {
  const me = await requireMe();
  const blocked = await assertNotImpersonating();
  if (blocked) return { error: blocked };
  if (!me.is_salesperson) return { error: SALES_ONLY };
  const path = `${me.id}/${crypto.randomUUID()}.jpg`;
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from("point-photos").createSignedUploadUrl(path);
  if (error) {
    console.error("point photo upload link failed:", error.message);
    return { error: "The upload didn't finish — check your signal and try again" };
  }
  return { path, url: data.signedUrl };
}

// Admins --------------------------------------------------------------------

/** Refreshes on failure too: most refusals mean the admin's screen is out of date. */
const finish = (error: { message: string } | null, ok: string): ActionState => {
  revalidatePath("/", "layout");
  return error ? { error: error.message } : { ok };
};

const decisionSchema = z
  .object({
    id: z.uuid(),
    approve: z.boolean(),
    // Checked but passed on as is: the database compares it to the microsecond
    updatedAt: z.iso.datetime({ offset: true }),
    reason: z.string().trim().max(500, "Keep the reason to 500 characters or fewer").optional(),
  })
  .refine((d) => d.approve || d.reason, "Say why it was declined");

/** Approves a waiting request, or declines a waiting or approved one. `updatedAt` is the version the admin was looking at. */
export async function decidePoint(id: string, approve: boolean, updatedAt: string, reason?: string): Promise<ActionState> {
  await requireAdmin();
  const blocked = await assertNotImpersonating();
  if (blocked) return { error: blocked };
  const parsed = decisionSchema.safeParse({ id, approve, updatedAt, reason });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue?.path[0] === "reason" || issue?.code === "custom" ? issue.message : NOT_FOUND };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_point_request", {
    p_id: parsed.data.id,
    p_approve: parsed.data.approve,
    p_reason: parsed.data.reason ?? null,
    p_updated_at: parsed.data.updatedAt,
  });
  return finish(error, parsed.data.approve ? "Approved" : "Declined");
}

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

const parseJson = (raw: unknown): unknown => {
  try {
    return JSON.parse(String(raw));
  } catch {
    return null;
  }
};

/** Closes a month with the figures the admin reviewed. `close_pot` refuses them if points or deals changed since. */
export async function closePot(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const blocked = await assertNotImpersonating();
  if (blocked) return { error: blocked };
  const month = monthSchema.safeParse(formData.get("month"));
  const figures = closeFiguresSchema.safeParse(parseJson(formData.get("figures")));
  if (!month.success || !figures.success) return { error: "Those figures couldn't be read — reload the page and try again" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("close_pot", {
    p_month: month.data,
    p_cars: figures.data.cars,
    p_per_car: figures.data.per_car,
    p_payouts: figures.data.payouts,
  });
  return finish(error, "Pot closed");
}

/** Removes a closed pot's spiffs and unlocks its requests. */
export async function reopenPot(month: string): Promise<ActionState> {
  await requireAdmin();
  const blocked = await assertNotImpersonating();
  if (blocked) return { error: blocked };
  const parsed = monthSchema.safeParse(month);
  if (!parsed.success) return { error: "That month isn't valid" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("reopen_pot", { p_month: parsed.data });
  return finish(error, "Pot reopened");
}
