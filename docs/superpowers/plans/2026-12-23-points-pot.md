# Points and Monthly Pot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Salespeople request points with evidence, admins approve them, and closing the month splits a $50-per-car pot into spiffs.

**Architecture:** Migration 0012 holds requests, closes and payouts behind RLS and security-definer functions. A pure TypeScript function splits the pot; the database verifies its result before writing spiffs to `adjustments`, which already flow into commission totals. One `/points` page shows salesperson and admin sections by role. Photos go straight from the phone to a private Supabase bucket through a signed upload URL.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript strict, Tailwind v4, Supabase (Postgres, RLS, Storage), zod, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-23-points-pot-design.md`

## Global Constraints

- Items, 1 point each: `Social content`, `Customer review`, `Facebook Marketplace listing`, `Lot org (weekly)`.
- Pot = store units × per-car amount (default $50). House deals count; a split deal counts once.
- First month `2027-01`, stored in the database, not hard-coded in the app.
- Months are `YYYY-MM` in America/Chicago.
- Inactive people get no share. Their points leave the team total; the full pot goes to active people.
- Salespeople never see a teammate's points, requests, evidence or payout.
- Pot screens say "Pot closed", never "Month closed".
- Every action re-checks the viewer and calls `assertNotImpersonating()`; every input goes through zod.
- `src/lib/commission/engine.ts` and existing test files are not modified. No new npm dependencies.
- Mobile standards in `CLAUDE.md`: 360px, 44px targets, `input` utility, no hover-only, no text under 12px.
- **Production is the only database today.** Never create test points there. `npm run db:migrate`, creating a test project, and deploying each need Malcolm's OK at that moment.
- **Commits:** the "Commit" steps apply only if Malcolm approves commits on this work branch at kickoff. Otherwise skip them. Never push or merge to `main` without his OK.

## Builder calls (tell Malcolm)

1. **Database tests need no install.** They run on a throwaway local Postgres (already on this Mac via Homebrew) with small stand-ins for Supabase's auth and storage tables. Only the browser check needs a real test Supabase project.
2. **Someone paid from the pot who later goes inactive** still appears on the Store page for that month. They get no store volume spiff unless today's rule already gives it.
3. **An approval is refused if the request changed** after the admin's page loaded.
4. **Withdrawing a request deletes it and its photo.** Photos attached to a live request can't be deleted.

## Review Focus

- Salesperson edits a request while an admin is approving it → the approval is refused with "This request changed — review it again". Task 2.
- Link typed as `facebook.com/x`, or `javascript:…` → the first is saved with `https://`, the second is rejected. Tasks 2 and 3.
- Two admins tap "Close pot" together → one set of spiffs, and the second sees "This pot is already closed". Task 2.
- Request submitted at 11 PM Central on the 31st → counts for that month and "today" is accepted. Tasks 2 and 3.
- A phone photo the browser can't read, or an upload that drops → a clear error, with the note and other fields still filled in. Tasks 4 and 7.

## Files

| File | Responsibility |
|---|---|
| `supabase/migrations/0012_points_pot.sql` | Tables, policies, functions, bucket |
| `scripts/test-db/supabase-stub.sql`, `scripts/test-db/points.ts`, `scripts/test-db/run.sh` | Local database tests |
| `scripts/seed-test-db.ts` | Made-up data for the browser test project |
| `src/lib/commission/pot.ts` + `pot.test.ts` | Pot split |
| `src/lib/points/request.ts` + `request.test.ts` | Request types, validation, link cleanup, duplicate and standings helpers |
| `src/lib/data.ts` | Reads |
| `src/app/(app)/points/page.tsx` | The Points page |
| `src/app/(app)/points/new/page.tsx`, `[id]/page.tsx`, `request-form.tsx`, `photo-field.tsx` | Request form |
| `src/app/(app)/points/actions.ts` | All points mutations |
| `src/app/(app)/points/my-points.tsx`, `queue.tsx`, `decide-controls.tsx`, `standings.tsx`, `pot-controls.tsx` | Page sections |
| `src/components/pot-notice.tsx` | "Points pot not closed yet" |

---

### Task 1: Pot split

**Files:** Create `src/lib/commission/pot.ts`, `src/lib/commission/pot.test.ts`

**Interfaces — Produces:**
```ts
export type PointStanding = { staffId: string; points: number };
export type PotShare = PointStanding & { amount: number }; // dollars, 2 decimals
export const splitPot: (pot: number, standings: PointStanding[]) => PotShare[];
export const estimateShare: (pot: number, points: number, teamPoints: number) => number;
```

- [ ] **Step 1: Write the failing tests**

```ts
const amounts = (r: PotShare[]) => Object.fromEntries(r.map((s) => [s.staffId, s.amount]));
const total = (r: PotShare[]) => Math.round(r.reduce((t, s) => t + s.amount * 100, 0));

it("pays each person their percentage of the points", () => {
  expect(amounts(splitPot(3000, [{ staffId: "a", points: 10 }, { staffId: "b", points: 30 }]))).toEqual({ a: 750, b: 2250 });
});
it("shares add up to the pot exactly", () => {
  const r = splitPot(100, ["a", "b", "c"].map((staffId) => ({ staffId, points: 1 })));
  expect(total(r)).toBe(10000);
  expect(amounts(r)).toEqual({ a: 33.34, b: 33.33, c: 33.33 });
});
it("gives leftover cents to the largest remainders", () => {
  expect(amounts(splitPot(0.05, [{ staffId: "a", points: 2 }, { staffId: "b", points: 1 }]))).toEqual({ a: 0.03, b: 0.02 });
});
it("does not depend on input order", () => {
  const s = [{ staffId: "b", points: 1 }, { staffId: "a", points: 1 }, { staffId: "c", points: 1 }];
  expect(amounts(splitPot(100, s))).toEqual(amounts(splitPot(100, [...s].reverse())));
});
it("one person with every point gets the whole pot", () => {
  expect(amounts(splitPot(1850, [{ staffId: "a", points: 3 }]))).toEqual({ a: 1850 });
});
it("leaves out people with no points, and pays nothing when nobody has any", () => {
  expect(splitPot(500, [{ staffId: "a", points: 1 }, { staffId: "b", points: 0 }])).toHaveLength(1);
  expect(splitPot(500, [{ staffId: "a", points: 0 }])).toEqual([]);
});
it("estimates a share, and is zero with no team points", () => {
  expect(estimateShare(1850, 6, 24)).toBe(462.5);
  expect(estimateShare(1850, 0, 0)).toBe(0);
});
```

- [ ] **Step 2:** Run `npx vitest run src/lib/commission/pot.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement in whole cents: floor each share, then hand out the leftover cents by largest remainder, ties by `staffId` ascending.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit `feat: add points pot split`.

---

### Task 2: Database

**Files:** Create `supabase/migrations/0012_points_pot.sql`, `scripts/test-db/supabase-stub.sql`, `scripts/test-db/points.ts`, `scripts/test-db/run.sh`. Modify `package.json` (`"test:db": "scripts/test-db/run.sh"`), `supabase/CLAUDE.md`.

**Interfaces — Produces (tables):**
- `commission_settings.pot_per_car numeric(10,2) not null default 50 check (pot_per_car >= 0)`
- `points_config(id int primary key default 1 check (id = 1), start_month text not null)`, seeded `2027-01`. Readable by active staff.
- `point_items(id text primary key, name text, needs_evidence boolean, sort_order int)`, seeded in the Global Constraints order with ids `social`, `review`, `marketplace`, `lot_org`. Only `lot_org` has `needs_evidence = false`. Readable by active staff.
- `point_requests(id uuid, staff_id, item_id, work_date date, month text, note text, link text null, photo_path text null, status text check in ('waiting','approved','declined'), decline_reason text null, decided_by null, decided_at null, created_at, updated_at)`. Read by owner or admin. Index on `(month, status)` and `(staff_id, month)`.
- `pot_closes(month text primary key, cars int, per_car numeric, pot numeric, team_points int, closed_by, closed_at)`. Readable by admins.
- `pot_payouts(month references pot_closes on delete cascade, staff_id, points int, amount numeric, primary key (month, staff_id))`. Read by owner or admin.
- `adjustments.pot_month text null references pot_closes(month)`. Replace `adjustments_admin` so both `using` and `with check` are `is_admin() and pot_month is null`. `adjustments_read` is unchanged.
- Private storage bucket `point-photos`, 5 MB limit, `image/jpeg` only. Object names are `<staff id>/<uuid>.jpg`. Policies: insert into your own folder if you're an active salesperson; select if owner or admin; delete your own only when no `point_requests.photo_path` references it; no update policy.

No table gets a write policy for users. All functions are `security definer set search_path = public`, revoked from `public, anon`, granted to `authenticated`.

**Interfaces — Produces (functions):**

| Function | Behaviour |
|---|---|
| `save_point_request(p jsonb) returns uuid` | Keys `id, item_id, work_date, note, link, photo_path`. Active salespeople only, always for themselves. No `id` creates; an `id` edits their own `waiting` or `declined` request, sets `waiting`, and clears the decision fields. |
| `withdraw_point_request(p_id uuid) returns text` | Deletes your own `waiting` request and returns its `photo_path`. |
| `decide_point_request(p_id uuid, p_approve boolean, p_reason text, p_updated_at timestamptz) returns void` | Admin only. `waiting` → `approved` or `declined`; `approved` → `declined`. |
| `pot_summary(p_month text) returns table (cars int, per_car numeric, pot numeric, team_points int, closed boolean, has_activity boolean)` | Any active staff. The closed snapshot if closed, live otherwise. Zeros before the start month. `has_activity` = an active person has a waiting or approved request. |
| `close_pot(p_month text, p_cars int, p_per_car numeric, p_payouts jsonb) returns void` | Admin only. `p_payouts` is `[{staff_id, points, amount}]`. |
| `reopen_pot(p_month text) returns void` | Admin only. Deletes that month's pot adjustments, payouts and close. |

- Every write takes `pg_advisory_xact_lock(hashtext('points:' || month))` for each month it touches, in sorted order, then checks the close.
- `per_car` uses the latest `effective_month` on or before the month, or the earliest row if there is none, matching `getSettingsFor`.
- `close_pot` checks, in order: admin, start month, month over, not closed, no waiting requests from active people, cars and per-car match its own count, payouts match every active person's approved points exactly, amounts sum to the pot (or the list is empty when there are no points), and each amount is within $0.01 of its exact share.
- The spiff note is `Points pot — 6 of 24 points`, and `created_by` is the admin.

**Exact error messages:**
- `This pot is closed — ask an admin to reopen it`
- `This pot is already closed`
- `This request changed — review it again`
- `Points or deals changed — check the new numbers and close again`
- `Clear the waiting requests first`
- `This month isn't over yet`
- `Points start in January 2027` (month name built from the config)
- `The work date can't be in the future`
- `Add a note`
- `Add a link or a photo`
- `Links must start with http:// or https://`
- `Say why it was declined`
- Role failures use errcode `42501`.

- [ ] **Step 1: Write the test harness.** `run.sh` creates a temporary cluster with `initdb` in `mktemp -d`, starts it on a Unix socket only (`listen_addresses=''`), applies the stub and then every migration in order, runs `points.ts` with `TEST_DATABASE_URL`, and always stops and deletes the cluster on exit. `points.ts` exits unless `TEST_DATABASE_URL` points to a socket path, and never reads `.env.local`. The stub provides roles `anon`, `authenticated`, `service_role`; default table grants matching Supabase's; `auth.jwt()` reading `request.jwt.claims`; and `storage.buckets`, `storage.objects` (RLS on) and `storage.foldername(text)`.
- [ ] **Step 2: Write the failing checks.** Each runs in a rolled-back transaction as the named user, with made-up staff: salespeople A, B and C, an admin, a porter. Set `start_month` to two months ago so a finished month exists.
  - Requests: A creates one → `waiting`, with the month taken from the work date. A passing B's `staff_id` still creates A's. Porter → `42501`. Future date, date before the start, blank note, `javascript:` link → the exact messages. `review` with no link or photo is refused; `lot_org` with only a note is accepted. A `photo_path` in B's folder is refused. Today in Chicago is accepted when UTC is already tomorrow.
  - Privacy: A selects zero of B's `point_requests`, `pot_payouts` and storage objects. A's direct insert, update and delete on every new table change nothing. `pot_summary` returns only its six columns.
  - Decisions: A can't decide. An admin approves. A stale `p_updated_at` is refused. Declining without a reason is refused. Approved → declined works. Declined → resubmitted returns to `waiting` with the reason cleared. A can't edit or withdraw an approved request.
  - Summary: 3 deals including one split and one house → 3 cars, $150. Making B inactive drops B's points from `team_points`. A rate change effective next month leaves this month alone.
  - Close: refused while the month is running, while an active person has a waiting request, with wrong cars, with a missing person, with an inactive person included, and with amounts that don't sum. Not blocked by an inactive person's waiting request. On success the adjustments equal the payouts. A second close is refused. With no points and an empty list, it closes and adds no spiffs.
  - After close: saves, withdrawals and decisions for that month are refused. An admin's direct delete, update or insert of a `pot_month` adjustment has no effect or is refused. Ordinary spiffs still work. A deal added later leaves `pot_summary` at the snapshot.
  - Reopen: A can't. An admin's reopen removes the spiffs and payouts and leaves other spiffs. Closing again works.
  - Two connections calling `close_pot` at once → exactly one succeeds.
- [ ] **Step 3:** Run `npm run test:db`. Expected: FAIL, `point_requests` does not exist.
- [ ] **Step 4:** Write the migration as a draft at `dev/active/points-pot/0012_points_pot.sql` (gitignored); `run.sh` takes an optional draft path to apply last. The protection hook locks files in `supabase/migrations/` once they exist, so create the real file only when the draft passes. If it needs changes after that, stop and ask Malcolm.
- [ ] **Step 5:** Run `npm run test:db -- dev/active/points-pot/0012_points_pot.sql`, fix the draft until every check passes, then create the real migration from it and run `npm run test:db`. Expected: every check passes and the temporary cluster is gone.
- [ ] **Step 6:** Commit `feat: add points and pot database rules`.

---

### Task 3: Helpers and reads

**Files:** Create `src/lib/points/request.ts`, `src/lib/points/request.test.ts`. Modify `src/lib/data.ts`.

**Interfaces — Produces:**
```ts
// request.ts (pure)
export type PointStatus = "waiting" | "approved" | "declined";
export type PointItem = { id: string; name: string; needsEvidence: boolean };
export type PointRequest = {
  id: string; staffId: string; itemId: string; workDate: string; month: string; note: string;
  link: string | null; photoPath: string | null; status: PointStatus; declineReason: string | null;
  createdAt: string; updatedAt: string;
};
export const cleanLink: (raw: string) => string | null;            // null when blank; throws on anything but http(s)
export const requestSchema: z.ZodType;                              // id?, item_id, work_date, note (1–500), link, photo_path
export const duplicateLinkIds: (requests: PointRequest[]) => Set<string>;
export const standingsFor: (requests: PointRequest[], activeIds: ReadonlySet<string>) =>
  { staffId: string; points: number; byItem: Record<string, number> }[]; // approved only, most points first
export const approvedCount: (requests: PointRequest[], staffId: string, itemId: string, month: string) => number;

// data.ts
export type PotSummary = { cars: number; perCar: number; pot: number; teamPoints: number; closed: boolean; hasActivity: boolean };
export const getPointsStartMonth: () => Promise<string>;
export const getPointItems: () => Promise<PointItem[]>;
export const getPotSummary: (month: string) => Promise<PotSummary>;
export const getPointRequests: (opts: { month?: string; staffId?: string; status?: PointStatus }) => Promise<PointRequest[]>;
export const getPointRequest: (id: string) => Promise<PointRequest | null>;
export const getPotPayouts: (month: string, staffId?: string) => Promise<PotShare[]>;
export const getPhotoUrls: (paths: string[]) => Promise<Map<string, string>>; // signed, 1 hour
export const getWaitingPointCount: () => Promise<number>;           // active people only; 0 unless viewer.me is an admin
export const isPotPending: (month: string) => Promise<boolean>;     // calendar month over, on/after start, not closed, hasActivity
```
`Adjustment` gains `pot_month: string | null`; `SettingsRow` gains `pot_per_car: number`.

- [ ] **Step 1: Write the failing tests**
  - `cleanLink("facebook.com/x")` → `"https://facebook.com/x"`; `cleanLink("  ")` → `null`; `javascript:alert(1)` and `ftp://x.com` throw.
  - `duplicateLinkIds` treats `https://Facebook.com/x/` and `https://facebook.com/x` as the same and returns both ids. It ignores blank links and keeps different query strings apart.
  - `standingsFor` counts approved only, leaves out inactive ids, and sorts by points.
  - `approvedCount` counts only the matching person, item, month and `approved` status.
- [ ] **Step 2:** Run `npx vitest run src/lib/points/request.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the helpers and reads. Any read shown to a salesperson filters by `viewer.me.id`, because view-as queries run as the admin.
- [ ] **Step 4:** In `getStoreMonth`, also include anyone with a `pot_month` adjustment for the month. Pass `storeUnits: 0` for a person included only for that reason.
- [ ] **Step 5:** Run `scripts/verify.sh`. Expected: `✔ All checks passed`.
- [ ] **Step 6:** Commit `feat: add points data reads`.

---

### Task 4: Salesperson page and request form

**Files:** Create `points/page.tsx`, `points/my-points.tsx`, `points/new/page.tsx`, `points/[id]/page.tsx`, `points/request-form.tsx`, `points/photo-field.tsx`, `points/actions.ts` (all under `src/app/(app)/`). Modify `src/components/app-shell.tsx`, `src/app/(app)/layout.tsx`.

**Interfaces — Produces:**
```ts
export async function savePointRequest(_: ActionState, formData: FormData): Promise<ActionState>; // redirects to /points?month=
export async function withdrawPointRequest(id: string): Promise<ActionState>;
export async function createPhotoUpload(): Promise<{ path: string; url: string } | { error: string }>;
```

- [ ] **Step 1:** Add the `Points` tab after History for salespeople and after Deals for admins, once for someone who is both. Pass `pointsCount` through the layout with the same catch-and-log pattern as `alertCount`. Porter-only users get no tab, and `/points` redirects them to `/inventory`.
- [ ] **Step 2:** Build `my-points.tsx` to match the spec's sketch: pot and cars, `6 of 24`, `Estimated share` (or `Paid share` from `pot_payouts` once closed), `Request a point`, then requests grouped Waiting, Declined, Approved. Before the start month, show `Points start January 1` built from `getPointsStartMonth()`.
- [ ] **Step 3:** Build the form: item, work date (default `todayIso()`, max today), note, link (`type="url"` rejects bare domains, so use `type="text" inputMode="url" autoCapitalize="none"`), photo. Waiting requests can be edited or withdrawn; declined ones show the reason and `Fix and resubmit`; approved or pot-closed ones are read-only. Hide all write controls while viewing as someone.
- [ ] **Step 4:** Build `photo-field.tsx`: `<input type="file" accept="image/*">` with no `capture`, so phones offer camera and library. Resize on a canvas to 1600px on the long edge, JPEG quality 0.8, then PUT to the signed URL. Submit is disabled while uploading. Errors keep the form filled in: `That photo couldn't be read — try a screenshot or a different photo` and `The upload didn't finish — check your signal and try again`.
- [ ] **Step 5:** `withdrawPointRequest` and replacing a photo delete the old object after the database call succeeds. A failed delete is logged and doesn't fail the action.
- [ ] **Step 6:** Run `scripts/verify.sh && npm run build`. Expected: both pass.
- [ ] **Step 7:** Commit `feat: let salespeople request points`.

---

### Task 5: Admin approval and month close

**Files:** Create `points/queue.tsx`, `points/decide-controls.tsx`, `points/standings.tsx`, `points/pot-controls.tsx`. Modify `points/page.tsx`, `points/actions.ts`.

**Interfaces — Consumes:** `splitPot`, `standingsFor`, `duplicateLinkIds`, `approvedCount`, the Task 2 functions.
**Produces:**
```ts
export async function decidePoint(id: string, approve: boolean, updatedAt: string, reason?: string): Promise<ActionState>;
export async function closePot(_: ActionState, formData: FormData): Promise<ActionState>; // month + the reviewed figures as JSON
export async function reopenPot(month: string): Promise<ActionState>;
```

- [ ] **Step 1:** Queue: waiting requests from active people across all open months, oldest first. Each shows person, item, date, note, link (`target="_blank" rel="noopener noreferrer"`), photo, `4 approved this month`, and `Same link used on another request` when it applies, checked against all requests.
- [ ] **Step 2:** `Approve` is one tap. `Decline` opens a required reason field. Approved requests listed in the standings can be declined the same way until the pot closes.
- [ ] **Step 3:** Standings: each person's points by item, percentage and payout from `splitPot`. Item columns hide below `sm`. Under it, `Not included (inactive):` with names.
- [ ] **Step 4:** Close controls: shown once the calendar month is over. The review shows cars × rate, the pot, and each payout. It says `Anyone who should be paid but has been made inactive needs to be reactivated before you close.` The button reads `Close pot and add spiffs`. It's disabled with `Clear the waiting requests first` when any wait.
- [ ] **Step 5:** `closePot` submits the figures the admin reviewed, not freshly calculated ones, so the database can refuse stale numbers.
- [ ] **Step 6:** Once closed, show `Pot closed` with who and when. If live cars × the stored rate differs from the stored pot, show `Deals changed since closing — the pot would now be $X (was $Y)`. `Reopen pot` confirms with `This removes everyone's pot payout for January until you close it again.`
- [ ] **Step 7:** Run `scripts/verify.sh && npm run build`. Expected: both pass.
- [ ] **Step 8:** Commit `feat: approve points and close the pot`.

---

### Task 6: Settings, Spiffs and notices

**Files:** Create `src/components/pot-notice.tsx`. Modify `admin/settings/page.tsx`, `admin/spiffs/page.tsx`, `admin/actions.ts`, `admin/page.tsx`, `dashboard/page.tsx`.

- [ ] **Step 1:** Add `Points pot per car` (`name="pot_per_car"`) to Settings → Gross & spiffs and to `settingsSchema`, rejecting negatives.
- [ ] **Step 2:** On Spiffs, rows with `pot_month` show `From points pot` linking to `/points?month=…` in place of Remove. `deleteAdjustment` returns `That spiff comes from the points pot — reopen the pot to change it` when nothing was deleted.
- [ ] **Step 3:** `PotNotice({ month, admin }: { month: string; admin: boolean })` shows `Points pot not closed yet` when `isPotPending(month)`. It links to `/points?month=…`; the admin version adds `Close it before you run pay.` Add it under the month heading on the dashboard and Store pages.
- [ ] **Step 4:** Run `scripts/verify.sh && npm run build`. Expected: both pass.
- [ ] **Step 5:** Commit `feat: connect the points pot to settings and pay screens`.

---

### Task 7: Browser check on a test project

**Files:** Create `scripts/seed-test-db.ts`. Modify `scripts/mobile-audit.ts` (add `/points` as sales and admin, `/points/new` as sales).

- [ ] **Step 1: Ask Malcolm** to create a second, empty Supabase project, or to approve installing Docker and the Supabase CLI. He puts its keys in an env file outside the repo. Do not touch `.env.local`.
- [ ] **Step 2:** `seed-test-db.ts` refuses to run unless `TEST_PROJECT_REF` is set, appears in both `NEXT_PUBLIC_SUPABASE_URL` and `POSTGRES_URL_NON_POOLING`, and the `deals` table is empty. It creates made-up staff, settings, last month's deals, and logins at `@shaver.test`, and sets `start_month` to last month.
- [ ] **Step 3:** Apply all migrations to the test project, seed it, and start the app with that env file. Variables already set in the shell win over `.env.local`. Before signing in, confirm the browser's network requests and the server's configured URL both show the test project.
- [ ] **Step 4:** At 360px: request with a photo → decline → fix and resubmit → approve → close → see `Paid share` and the dashboard total rise by that amount → reopen → total returns.
- [ ] **Step 5:** Also check: an unreadable file and a blocked upload keep the form filled in; view-as shows that person's points and no write controls; a teammate's `/points/<id>` is not found; the porter is redirected; a leaver disappears from the standings and the full pot moves to the others.
- [ ] **Step 6:** Run `npm run audit:mobile -- --routes points` against the test build. Expected: no overflow, small targets, small inputs or small text.
- [ ] **Step 7:** Commit `chore: add points test data and mobile checks`.

---

### Task 8: Docs, review and release

**Files:** Create `docs/decisions/0004-points-pot-and-photo-storage.md`. Modify `.claude/rules/domain-rules.md` (add the approved points rules, change nothing existing), the CLAUDE.md files in `src/lib`, `src/lib/commission`, `src/app`, `src/components`, `supabase` and the root, and `audit/DEVICE_TEST_CHECKLIST.md` (camera and library photo on iPhone and Android).

- [ ] **Step 1:** Write the docs. The decision covers admin-closed payouts, app-calculated and database-verified splits, and private photo storage.
- [ ] **Step 2:** Run the `verify` skill, `npm run test:db` and `npm run build`. Show the output.
- [ ] **Step 3:** Run the `code-reviewer` agent on the branch and fix confirmed problems.
- [ ] **Step 4: Ask Malcolm** before `npm run db:migrate`. Expected: `applied 0012_points_pot.sql`. It must run before the deploy, and the current live app keeps working with it.
- [ ] **Step 5:** Re-run the privacy checks on production inside rolled-back transactions, creating no lasting rows.
- [ ] **Step 6: Ask Malcolm** before merging to `main` and pushing, which deploys. Then load `/points` live and confirm it says points start January 1, or shows an empty January pot if it's already January.
- [ ] **Step 7:** Remind Malcolm to give Joey an admin login on Admin → Staff if Joey doesn't have one.
