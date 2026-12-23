-- 0012: points and the monthly pot. Spec: docs/superpowers/specs/2026-12-23-points-pot-design.md
-- Salespeople request points, admins decide, and closing a month pays each person's share of the pot
-- as a spiff in `adjustments`. Tables expose SELECT policies only; every write goes through the
-- security-definer functions below. The split itself lives in src/lib/commission/pot.ts:
-- close_pot checks the submitted figures and never computes them.

-- Settings --------------------------------------------------------------------

alter table public.commission_settings
  add column pot_per_car numeric(10, 2) not null default 50 check (pot_per_car >= 0);

create table public.points_config (
  id int primary key default 1 check (id = 1),
  start_month text not null check (start_month ~ '^\d{4}-(0[1-9]|1[0-2])$')
);

insert into public.points_config (start_month) values ('2027-01');

create table public.point_items (
  id text primary key,
  name text not null,
  needs_evidence boolean not null default true, -- a link or a photo, on top of the note
  sort_order int not null default 0
);

insert into public.point_items (id, name, needs_evidence, sort_order) values
  ('social', 'Social content', true, 1),
  ('review', 'Customer review', true, 2),
  ('marketplace', 'Facebook Marketplace listing', true, 3),
  ('lot_org', 'Lot org (weekly)', false, 4);

-- Requests: one row is one point ----------------------------------------------

create table public.point_requests (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff (id),
  item_id text not null references public.point_items (id),
  work_date date not null,
  month text not null check (month ~ '^\d{4}-\d{2}$'), -- the work date's month
  note text not null,
  link text,
  photo_path text, -- object name in the point-photos bucket
  status text not null default 'waiting' check (status in ('waiting', 'approved', 'declined')),
  decline_reason text,
  decided_by uuid references public.staff (id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default clock_timestamp()
);

create index point_requests_month_status_idx on public.point_requests (month, status);
create index point_requests_staff_month_idx on public.point_requests (staff_id, month);
create index point_requests_photo_idx on public.point_requests (photo_path) where photo_path is not null;

-- Closed pots: the figures as they were when an admin closed the month ---------------

create table public.pot_closes (
  month text primary key check (month ~ '^\d{4}-\d{2}$'),
  cars int not null,
  per_car numeric(10, 2) not null,
  pot numeric(12, 2) not null,
  team_points int not null,
  closed_by uuid references public.staff (id),
  closed_at timestamptz not null default now()
);

create table public.pot_payouts (
  month text not null references public.pot_closes (month) on delete cascade,
  staff_id uuid not null references public.staff (id),
  points int not null,
  amount numeric(12, 2) not null check (amount >= 0),
  primary key (month, staff_id)
);

-- Set on spiffs that close_pot adds. Only close_pot and reopen_pot may touch those rows.
alter table public.adjustments
  add column pot_month text references public.pot_closes (month),
  add constraint adjustments_pot_month check (pot_month is null or pot_month = month);

-- A second guard against paying a pot twice
create unique index adjustments_pot_idx on public.adjustments (pot_month, staff_id) where pot_month is not null;

-- Internal helpers: called only by the functions below, not by app users -------------

create or replace function public.chicago_today(ts timestamptz default now())
returns date language sql stable set search_path = public as $$
  select (ts at time zone 'America/Chicago')::date
$$;

create or replace function public.check_points_month(p_month text)
returns void language plpgsql stable set search_path = public as $$
declare
  v_start text := (select start_month from public.points_config);
begin
  if p_month is null or p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'That month isn''t valid';
  end if;
  if p_month < v_start then
    raise exception 'Points start in %', to_char(to_date(v_start || '-01', 'YYYY-MM-DD'), 'FMMonth YYYY');
  end if;
end
$$;

-- Holds each month until the transaction ends, so a write and a close can't overlap, then refuses
-- closed months. Sorted, so two callers holding two months can't deadlock.
-- Callers must read the rows they act on AFTER this returns.
create or replace function public.lock_points_months(p_months text[])
returns void language plpgsql set search_path = public as $$
declare
  v_month text;
begin
  for v_month in select distinct x from unnest(p_months) x order by x loop
    perform pg_advisory_xact_lock(hashtext('points:' || v_month));
  end loop;
  if exists (select 1 from public.pot_closes where month = any (p_months)) then
    raise exception 'This pot is closed — ask an admin to reopen it';
  end if;
end
$$;

-- Same rule as getSettingsFor in src/lib/data.ts: the latest row on or before the month, else the earliest
create or replace function public.pot_per_car_for(p_month text)
returns numeric language sql stable set search_path = public as $$
  select coalesce(
    (select pot_per_car from public.commission_settings where effective_month <= p_month order by effective_month desc limit 1),
    (select pot_per_car from public.commission_settings order by effective_month limit 1)
  )
$$;

-- Approved points per person. Anyone inactive is left out, and so gets no share.
create or replace function public.approved_points(p_month text)
returns table (staff_id uuid, points int) language sql stable set search_path = public as $$
  select r.staff_id, count(*)::int
  from public.point_requests r
  join public.staff s on s.id = r.staff_id and s.active
  where r.month = p_month and r.status = 'approved'
  group by r.staff_id
$$;

revoke execute on function public.chicago_today(timestamptz), public.check_points_month(text),
  public.lock_points_months(text[]), public.pot_per_car_for(text), public.approved_points(text)
  from public, anon, authenticated;

-- Salespeople: request, fix, withdraw --------------------------------------------------

-- Also used by the photo upload policy
create or replace function public.is_active_salesperson()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where id = public.my_staff_id() and is_salesperson)
$$;

-- p: id (to edit), item_id, work_date, note, link, photo_path. Always for the caller; other keys are ignored.
create or replace function public.save_point_request(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := public.my_staff_id();
  v_id uuid;
  v_work_date date;
  v_month text;
  v_note text := btrim(p ->> 'note', E' \t\r\n');
  v_link text := nullif(btrim(p ->> 'link', E' \t\r\n'), '');
  v_photo text := nullif(p ->> 'photo_path', '');
  v_item public.point_items;
  v_old_month text;
  v_old public.point_requests;
begin
  if not public.is_active_salesperson() then
    raise exception 'Only salespeople can request points' using errcode = '42501';
  end if;

  v_id := nullif(p ->> 'id', '')::uuid;
  v_work_date := nullif(p ->> 'work_date', '')::date;
  if v_work_date is null then
    raise exception 'Add the work date';
  end if;
  if v_work_date > public.chicago_today() then
    raise exception 'The work date can''t be in the future';
  end if;
  -- Dates before year 1 (including -infinity) count as year 0: before any start month
  v_month := case when v_work_date < date '0001-01-01' then '0000-01' else to_char(v_work_date, 'YYYY-MM') end;
  perform public.check_points_month(v_month);

  select * into v_item from public.point_items where id = p ->> 'item_id';
  if not found then
    raise exception 'Choose what the point is for';
  end if;
  if coalesce(v_note, '') !~ '\S' then
    raise exception 'Add a note';
  end if;
  if v_link !~* '^https?://\S' then
    raise exception 'Links must start with http:// or https://';
  end if;
  if v_photo !~ ('^' || v_me || '/[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}\.jpg$') then
    raise exception 'That photo can''t be used — add it again';
  end if;
  if v_item.needs_evidence and v_link is null and v_photo is null then
    raise exception 'Add a link or a photo';
  end if;

  if v_id is null then
    perform public.lock_points_months(array[v_month]);
    insert into public.point_requests (staff_id, item_id, work_date, month, note, link, photo_path)
      values (v_me, v_item.id, v_work_date, v_month, v_note, v_link, v_photo)
      returning id into v_id;
    return v_id;
  end if;

  -- Only to learn which month to lock; the row is read again once the locks are held
  select month into v_old_month from public.point_requests where id = v_id and staff_id = v_me;
  if not found then
    raise exception 'Request not found';
  end if;
  perform public.lock_points_months(array[v_old_month, v_month]);
  select * into v_old from public.point_requests where id = v_id and staff_id = v_me for update;
  if not found or v_old.month <> v_old_month or v_old.status not in ('waiting', 'declined') then
    raise exception 'This request changed — review it again';
  end if;

  update public.point_requests set
    item_id = v_item.id,
    work_date = v_work_date,
    month = v_month,
    note = v_note,
    link = v_link,
    photo_path = v_photo,
    status = 'waiting',
    decline_reason = null,
    decided_by = null,
    decided_at = null,
    updated_at = clock_timestamp()
  where id = v_id;
  return v_id;
end
$$;

-- Returns the photo's path so the app can delete the file
create or replace function public.withdraw_point_request(p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := public.my_staff_id();
  v_month text;
  v_photo text;
begin
  if v_me is null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  select month into v_month from public.point_requests where id = p_id and staff_id = v_me;
  if not found then
    raise exception 'Request not found';
  end if;
  perform public.lock_points_months(array[v_month]);
  delete from public.point_requests
    where id = p_id and staff_id = v_me and month = v_month and status = 'waiting'
    returning photo_path into v_photo;
  if not found then
    raise exception 'This request changed — review it again';
  end if;
  return v_photo;
end
$$;

-- Admins: decide ----------------------------------------------------------------------

-- p_updated_at is the version the admin was looking at; anything newer must be reviewed again
create or replace function public.decide_point_request(
  p_id uuid, p_approve boolean, p_reason text, p_updated_at timestamptz
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_month text;
  v_req public.point_requests;
  v_reason text := nullif(btrim(p_reason, E' \t\r\n'), '');
begin
  if not public.is_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_approve is null then
    raise exception 'Choose approve or decline';
  end if;
  select month into v_month from public.point_requests where id = p_id;
  if not found then
    raise exception 'This request changed — review it again';
  end if;
  perform public.lock_points_months(array[v_month]);
  select * into v_req from public.point_requests where id = p_id for update;
  if not found
     or v_req.month <> v_month
     or v_req.updated_at is distinct from p_updated_at
     or v_req.status = 'declined'
     or (p_approve and v_req.status = 'approved') then
    raise exception 'This request changed — review it again';
  end if;
  if not p_approve and v_reason is null then
    raise exception 'Say why it was declined';
  end if;
  update public.point_requests set
    status = case when p_approve then 'approved' else 'declined' end,
    decline_reason = case when p_approve then null else v_reason end,
    decided_by = public.my_staff_id(),
    decided_at = now(),
    updated_at = clock_timestamp()
  where id = p_id;
end
$$;

-- Everyone on staff: totals only, never who earned what ------------------------------------

create or replace function public.pot_summary(p_month text)
returns table (cars int, per_car numeric, pot numeric, team_points int, closed boolean, has_activity boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.my_staff_id() is null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_month is null or p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'That month isn''t valid';
  end if;
  if p_month < (select c.start_month from public.points_config c) then
    return query select 0, 0::numeric, 0::numeric, 0, false, false;
    return;
  end if;
  return query
    select
      coalesce(c.cars, live.cars),
      coalesce(c.per_car, live.per_car),
      coalesce(c.pot, live.cars * live.per_car),
      coalesce(c.team_points, live.team_points),
      c.month is not null,
      exists (
        select 1 from public.point_requests r
        join public.staff s on s.id = r.staff_id and s.active
        where r.month = p_month and r.status in ('waiting', 'approved')
      )
    from (
      select
        public.store_units(p_month) as cars,
        public.pot_per_car_for(p_month) as per_car,
        (select coalesce(sum(a.points), 0)::int from public.approved_points(p_month) a) as team_points
    ) live
    left join public.pot_closes c on c.month = p_month;
end
$$;

-- Admins: close and reopen ------------------------------------------------------------------

-- p_payouts: [{ "staff_id", "points", "amount" }], one per active person with approved points.
-- It is checked against this database's own figures; any difference means the admin reviews again.
create or replace function public.close_pot(p_month text, p_cars int, p_per_car numeric, p_payouts jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := public.my_staff_id();
  v_cars int;
  v_per_car numeric;
  v_pot numeric;
  v_team numeric;
begin
  if not public.is_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  perform public.check_points_month(p_month);
  if p_month >= to_char(public.month_start(), 'YYYY-MM') then
    raise exception 'This month isn''t over yet';
  end if;

  -- From here no request for the month can change. Read everything after this line.
  perform pg_advisory_xact_lock(hashtext('points:' || p_month));
  if exists (select 1 from public.pot_closes where month = p_month) then
    raise exception 'This pot is already closed';
  end if;
  if exists (
    select 1 from public.point_requests r
    join public.staff s on s.id = r.staff_id and s.active
    where r.month = p_month and r.status = 'waiting'
  ) then
    raise exception 'Clear the waiting requests first';
  end if;

  v_cars := public.store_units(p_month);
  v_per_car := public.pot_per_car_for(p_month);
  v_pot := v_cars * v_per_car;
  if p_cars is distinct from v_cars or p_per_car is distinct from v_per_car then
    raise exception 'Points or deals changed — check the new numbers and close again';
  end if;

  -- Shape first, in its own statements, so nothing below casts an unchecked value
  if jsonb_typeof(p_payouts) is distinct from 'array' then
    raise exception 'Points or deals changed — check the new numbers and close again';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_payouts) e
    where jsonb_typeof(e -> 'staff_id') is distinct from 'string'
      or jsonb_typeof(e -> 'points') is distinct from 'number'
      or jsonb_typeof(e -> 'amount') is distinct from 'number'
  ) then
    raise exception 'Points or deals changed — check the new numbers and close again';
  end if;

  select coalesce(sum((e ->> 'points')::numeric), 0) into v_team from jsonb_array_elements(p_payouts) e;
  if exists (
    -- Everyone with points is listed, nobody else is, and each amount is whole cents within a cent
    -- of pot × points ÷ team points (multiplied out, so the comparison is exact)
    select 1
    from (
      select e ->> 'staff_id' as staff_id, (e ->> 'points')::numeric as points, (e ->> 'amount')::numeric as amount
      from jsonb_array_elements(p_payouts) e
    ) paid
    full join (select a.staff_id::text as staff_id, a.points from public.approved_points(p_month) a) earned
      on earned.staff_id = paid.staff_id
    where paid.points is distinct from earned.points
      or paid.amount < 0
      or paid.amount <> round(paid.amount, 2)
      or abs(paid.amount * v_team - v_pot * paid.points) > 0.01 * v_team
  ) or (
    select count(*) <> count(distinct e ->> 'staff_id')
      or (count(*) > 0 and sum((e ->> 'amount')::numeric) <> v_pot)
    from jsonb_array_elements(p_payouts) e
  ) then
    raise exception 'Points or deals changed — check the new numbers and close again';
  end if;

  insert into public.pot_closes (month, cars, per_car, pot, team_points, closed_by)
    values (p_month, v_cars, v_per_car, v_pot, v_team, v_me);
  insert into public.pot_payouts (month, staff_id, points, amount)
    select p_month, (e ->> 'staff_id')::uuid, (e ->> 'points')::numeric, (e ->> 'amount')::numeric
    from jsonb_array_elements(p_payouts) e;
  insert into public.adjustments (staff_id, month, amount, note, created_by, pot_month)
    select o.staff_id, p_month, o.amount, format('Points pot — %s of %s points', o.points, v_team), v_me, p_month
    from public.pot_payouts o
    where o.month = p_month and o.amount > 0;
end
$$;

create or replace function public.reopen_pot(p_month text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('points:' || p_month));
  delete from public.adjustments where pot_month = p_month;
  delete from public.pot_closes where month = p_month; -- payouts go with it
  if not found then
    raise exception 'This pot isn''t closed';
  end if;
end
$$;

revoke execute on function public.is_active_salesperson(), public.save_point_request(jsonb),
  public.withdraw_point_request(uuid), public.decide_point_request(uuid, boolean, text, timestamptz),
  public.pot_summary(text), public.close_pot(text, int, numeric, jsonb), public.reopen_pot(text) from public, anon;
grant execute on function public.is_active_salesperson(), public.save_point_request(jsonb),
  public.withdraw_point_request(uuid), public.decide_point_request(uuid, boolean, text, timestamptz),
  public.pot_summary(text), public.close_pot(text, int, numeric, jsonb), public.reopen_pot(text) to authenticated;

-- Row level security ------------------------------------------------------------------------

alter table public.points_config enable row level security;
alter table public.point_items enable row level security;
alter table public.point_requests enable row level security;
alter table public.pot_closes enable row level security;
alter table public.pot_payouts enable row level security;

-- Explicit, because since 2026-10-30 Supabase doesn't grant the API roles anything on new tables
grant select on public.points_config, public.point_items, public.point_requests,
  public.pot_closes, public.pot_payouts to authenticated;
grant select, insert, update, delete on public.points_config, public.point_items, public.point_requests,
  public.pot_closes, public.pot_payouts to service_role;

create policy points_config_read on public.points_config for select to authenticated
  using ((select public.my_staff_id()) is not null);
create policy point_items_read on public.point_items for select to authenticated
  using ((select public.my_staff_id()) is not null);
create policy point_requests_read on public.point_requests for select to authenticated
  using ((select public.is_admin()) or staff_id = (select public.my_staff_id()));
create policy pot_closes_read on public.pot_closes for select to authenticated
  using ((select public.is_admin()));
create policy pot_payouts_read on public.pot_payouts for select to authenticated
  using ((select public.is_admin()) or staff_id = (select public.my_staff_id()));

-- Admins keep writing ordinary spiffs directly, but not the pot's (adjustments_read is unchanged)
drop policy adjustments_admin on public.adjustments;
create policy adjustments_admin on public.adjustments for all to authenticated
  using ((select public.is_admin()) and pot_month is null)
  with check ((select public.is_admin()) and pot_month is null);

-- Photos: private, named <staff id>/<uuid>.jpg. No update policy, so a photo can't be swapped later. ---

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('point-photos', 'point-photos', false, 5242880, array['image/jpeg']);

create policy point_photos_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'point-photos'
  and (select public.is_active_salesperson())
  and name ~ ('^' || (select public.my_staff_id()) || '/[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}\.jpg$')
);
create policy point_photos_read on storage.objects for select to authenticated using (
  bucket_id = 'point-photos'
  and ((select public.is_admin()) or (storage.foldername(name))[1] = (select public.my_staff_id())::text)
);
create policy point_photos_delete on storage.objects for delete to authenticated using (
  bucket_id = 'point-photos'
  and (storage.foldername(name))[1] = (select public.my_staff_id())::text
  and not exists (select 1 from public.point_requests r where r.photo_path = objects.name)
);
