import { z } from "zod";
import { todayIso } from "../months";
import { needsNote } from "./needs-note";

export type PointStatus = "waiting" | "approved" | "declined";

export type PointItem = { id: string; name: string };

export type PointRequest = {
  id: string;
  staffId: string;
  itemId: string;
  workDate: string;
  month: string;
  note: string;
  link: string | null;
  photoPath: string | null;
  status: PointStatus;
  declineReason: string | null;
  createdAt: string;
  /** The database's exact string: approving compares it, so never round-trip it through a Date */
  updatedAt: string;
};

const BAD_LINK = "Links must start with http:// or https://";
const MAX_NOTE = 500;
const MAX_LINK = 2000;

const parseUrl = (raw: string): URL | null => {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
};

/** The site a link really opens, whatever its text looks like. Null when it can't be read or isn't a web link. */
export const linkHost = (link: string): string | null => {
  const url = parseUrl(link);
  return url && /^https?:$/.test(url.protocol) ? url.hostname : null;
};

/** An http(s) URL, adding https:// when there's no scheme. Null when blank; throws on anything else. */
export const cleanLink = (raw: string): string | null => {
  const text = raw.trim();
  if (!text) return null;
  const isHostAndPort = /^[^/:?#\s]+:\d+(?=[/?#]|$)/.test(text);
  const hasScheme = !isHostAndPort && /^[a-z][a-z0-9+.-]*:/i.test(text);
  const url = parseUrl(hasScheme ? text : `https://${text}`);
  const isWeb = url?.protocol === "http:" || url?.protocol === "https:";
  // A real hostname has at least one dot between two parts. A user or password is refused because
  // facebook.com@evil.com reads as Facebook but opens evil.com.
  if (!url || !isWeb || url.username || url.password || !/[^.]\.[^.]/.test(url.hostname)) throw new Error(BAD_LINK);
  return url.href;
};

const linkField = z
  .string()
  .nullish()
  .transform((raw, ctx) => {
    try {
      const link = cleanLink(raw ?? "");
      if (link && link.length > MAX_LINK) ctx.addIssue({ code: "custom", message: "That link is too long" });
      return link;
    } catch {
      ctx.addIssue({ code: "custom", message: BAD_LINK });
      return z.NEVER;
    }
  });

/** The request form, checked against the time `now` returns when parsing. */
export const requestSchemaAt = (now: () => Date) =>
  z
    .object({
      id: z.string().optional(),
      item_id: z.string("Choose what the point is for").min(1, "Choose what the point is for"),
      work_date: z.iso
        .date({ error: "Add the work date", abort: true })
        .refine((date) => date <= todayIso(now()), "The work date can't be in the future"),
      note: z
        .string("Add a note")
        .trim()
        .max(MAX_NOTE, `Keep the note to ${MAX_NOTE} characters or fewer`),
      link: linkField,
      photo_path: z
        .string()
        .nullish()
        .transform((path) => path || null),
    })
    .refine((r) => r.note || !needsNote(r.item_id), { path: ["note"], message: "Add a note" });

export const requestSchema = requestSchemaAt(() => new Date());

/** Ignores the host's case and a trailing slash. Links the database let through but URL can't read compare as typed. */
const linkKey = (link: string): string => {
  const url = parseUrl(link);
  return url ? `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, "")}${url.search}${url.hash}` : link;
};

/** Ids of requests whose link is also on another request. */
export const duplicateLinkIds = (requests: PointRequest[]): Set<string> => {
  const byLink = new Map<string, string[]>();
  for (const r of requests) {
    if (!r.link) continue;
    const key = linkKey(r.link);
    byLink.set(key, [...(byLink.get(key) ?? []), r.id]);
  }
  return new Set([...byLink.values()].filter((ids) => ids.length > 1).flat());
};

/** Approved points per active person, most first (ties by staffId). Pass one month's requests. */
export const standingsFor = (
  requests: PointRequest[],
  activeIds: ReadonlySet<string>,
): { staffId: string; points: number; byItem: Record<string, number> }[] => {
  const byStaff = new Map<string, Record<string, number>>();
  for (const r of requests) {
    if (r.status !== "approved" || !activeIds.has(r.staffId)) continue;
    const byItem = byStaff.get(r.staffId) ?? {};
    byStaff.set(r.staffId, { ...byItem, [r.itemId]: (byItem[r.itemId] ?? 0) + 1 });
  }
  return [...byStaff]
    .map(([staffId, byItem]) => ({ staffId, points: Object.values(byItem).reduce((t, n) => t + n, 0), byItem }))
    .sort((a, b) => b.points - a.points || (a.staffId < b.staffId ? -1 : 1));
};

export const approvedCount = (requests: PointRequest[], staffId: string, itemId: string, month: string): number =>
  requests.filter(
    (r) => r.status === "approved" && r.staffId === staffId && r.itemId === itemId && r.month === month,
  ).length;
