# Server library

## Key files
- `data.ts` — the only server data layer (`server-only`). Viewer resolution (`getViewer`, `requireMe`, `requireAdmin`, `assertNotImpersonating`), reads (deals, staff, settings, products, holidays, paid months, units rollups) and month views (`getSalespersonMonth`, `getStoreMonth`, `getMonthCalendar`). Reads are wrapped in React `cache()`.
- `months.ts` — month math in America/Chicago (`currentMonth`, `shiftMonth`, `monthRange`, `isClosed`) and selling days (`isWorkingDay`, `workingDaysIn`, `workingDaysElapsed`). `months.test.ts` covers working days.
- `format.ts` — `money`, `money0`, `units`, `shortDate`.
- `supabase/server.ts` — per-request client with the user's session (RLS applies). Use this by default.
- `supabase/admin.ts` — service-role client (bypasses RLS). Only for login management after `requireAdmin`, and the inventory cron route (decision 0003).
- `inventory/` — VinCue feed parser (`parse-feed.ts`), `runIngest` (`ingest.ts`), `Vehicle` + list/search/days-on-lot helpers (`vehicle.ts`), Marketplace description template (`marketplace.ts`), how photos get saved per phone (`photo-save.ts`: iPhone shares, Android/desktop download), alert wording (`alerts.ts`; reads are `getMyAlerts`/`getMyAlertCount` in `data.ts`), deal-form suggestions (`vehicle-options.ts`; read `getDealVehicleOptions`), sales log rows + which departure a deal belongs to (`sales-log.ts`; read `getSalesLogData(month)`). Pure modules have colocated tests; `fixtures/vincue-sample.csv` is 3 real feed rows (no customer data).
- `points/` — pure points logic with colocated tests: request form schema, link cleaning and standings (`request.ts`), which items need a note (`needs-note.ts`, zod-free so the client form can import it), one person's points and share (`my-share.ts`), queue, close figures and closed-pot rows (`pot-review.ts`), per-car field (`pot-rate.ts`), "pot not closed" months (`pot-notice-months.ts`), photo upload state and resizing (`photo-state.ts`, `photo-size.ts`). Reads are in the "Points and pot" section of `data.ts`.
- `read-all.ts` — `readAll` pages past Supabase's ~1,000-row cap, which silently drops the rest. Use it for any read that can grow that large (e.g. point requests).
- `commission/` — the engine and pot split (own CLAUDE.md).

## Local conventions
<!-- added 2026-10-02: initial setup -->
- Postgres numerics arrive as strings — convert with the `num`/`numOrNull` helpers in `data.ts`.
<!-- added 2026-10-02: initial setup -->
- Paid months (`paid_months`) are the record for their month; show them as-is and only show recalculations to admins.
<!-- added 2026-10-02: initial setup -->
- Add new reads to `data.ts` next to similar ones; don't query Supabase directly from pages.
<!-- added 2026-12-23: points and pot -->
- View-as queries run as the real admin, so row security returns everyone's rows. A read of one person's requests or payouts must filter by the viewed person's id (`viewer.me.id`).
<!-- added 2026-12-23: points and pot -->
- A point request's `updatedAt` stays the database's exact string: `decide_point_request` compares it to the microsecond, so never pass it through a JS `Date`.
<!-- added 2026-12-23: points and pot -->
- Point photos are private: read them with signed URLs from the session client (`getPhotoUrls`), never the service role. Admins can sign anyone's, so pass only paths from requests the page may show.

## Where things live
- Who is viewing / impersonating: `getViewer` in `data.ts`; cookie name `VIEW_AS_COOKIE`.
- Prior personal best: `priorBestUnits`; team membership for store volume: `onTeamFor`.
