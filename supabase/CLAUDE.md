# Database (Supabase Postgres)

There is one database and it is production. `npm run db:migrate` applies pending files in `migrations/` in order and records them in `public._migrations`.

## Key files
- `migrations/0001_init.sql` — tables (staff, commission_settings, products, deals, deal_products, adjustments, paid_months), helpers (`my_staff_id`, `is_admin`, `month_start`, `store_units`), deal write functions, RLS.
- `0003` — NULL-safe ownership checks in `save_deal`/`delete_deal`.
- `0004` — RLS helpers wrapped in `(select …)` + `units_by_month()`.
- `0005` — `store_units_by_month()`. `0006` — holidays, `must_change_password`, `clear_my_password_flag()`. `0007` — `deals.needs_action` + `set_deal_needs_action()` (admin; appends the note to deal_notes).
- `0008` — inventory: `staff.is_porter`, `is_porter_or_admin()`, `inventory_feed` (admin-only; URL holds the dealer key), `vehicles` (never deleted; `in_stock`/`gone`), `vehicle_events`, `vehicle_posts` (porter/admin only), `inventory_runs`; `ingest_inventory()` (admin or service role; 30% safety stop), `set_vehicle_posted()`, `get_listing_phone()`; `save_deal` now refuses non-salesperson non-admins.
- `0009` — `inventory_alerts` (owner or admin can read), alerts created inside `ingest_inventory` for the poster (price changes collapse into one open alert; a departure dismisses price alerts and adds a sold alert), `dismiss_inventory_alert()` (sold → clears the post + `unposted` while the car is still gone); ingest now takes an advisory lock and treats a blank feed price as unchanged; `delete_deal` gets the same role guard as `save_deal`.
- `0010` — one open alert per car/person/kind (unique index); unposting a car dismisses its open price alerts; a car leaving twice keeps one open sold alert.
- `0011` — `deals.vehicle_id`; private `vehicle_for_deal(stock, sale_date)` (exact stock match, sale date on/after the car's lot date, most recent car wins; not callable by app users); `save_deal` re-sets the link on every save (0008 guards kept); one-time backfill.
- `0012` — points and the monthly pot: `commission_settings.pot_per_car`, `points_config` (start month), `point_items`, `point_requests`, `pot_closes`, `pot_payouts`, `adjustments.pot_month`, private `point-photos` bucket. Writes only via `save_point_request`, `withdraw_point_request`, `decide_point_request`, `close_pot`, `reopen_pot`; `pot_summary` gives everyone totals only. Every request write and close locks its month(s) first (`lock_points_months`), then reads. `close_pot` checks the split from `src/lib/commission/pot.ts` and never computes it. Admins can't write `adjustments` rows that have a `pot_month`: those are the pot's spiffs, and only `reopen_pot` removes them.
- `0013`–`0014` — limits on point requests: notes, links and decline reasons up to 5,000 characters, no links with a user or password, photos up to 50 MB.
- `0015` — a link or photo is optional for every item (`point_items.needs_evidence` is false), and a note is optional for lot org, saved as `''`.

## Local conventions
<!-- added 2026-12-23: points and pot -->
- Every `commission_settings` write must include `pot_per_car`: a new month's row without it silently gets the $50 default.
<!-- added 2026-10-02: initial setup -->
- Never edit an applied migration; add the next number. Migrations run inside a transaction.
<!-- added 2026-10-02: initial setup -->
- Deal writes only via `save_deal` / `delete_deal` / `set_deal_gross` / `set_deal_needs_action` (security definer). Tables expose SELECT policies to non-admins, never write policies.
<!-- added 2026-10-02: initial setup -->
- Wrap auth helpers in policies as `(select public.is_admin())` so they run once per query.
<!-- added 2026-10-02: initial setup -->
- Compare nullable ownership with `IS DISTINCT FROM` (house deals have no salesperson).
<!-- added 2026-10-02: initial setup -->
- After a migration, verify RLS as a salesperson: `set local role authenticated; select set_config('request.jwt.claims', '{"email":"…"}', true);` inside a rolled-back transaction.
<!-- added 2026-12-23: points and pot -->
- Test a migration locally before asking to apply it: `npm run test:db -- <draft.sql>`, then `npm run test:db`. It uses a throwaway Postgres 17 cluster (`scripts/test-db/`), never production. The Supabase parts are a stub, so re-check RLS on the real project after migrating.
<!-- added 2026-12-23: points and pot -->
- Grant new tables to the API roles explicitly (`grant select … to authenticated`): since 2026-10-30 Supabase no longer does it automatically.
