-- Links and photos are optional for every item, and a note is optional for lot org (it's saved as '').

-- save_point_request still asks for a link or photo on any item where this is true
update public.point_items set needs_evidence = false;

-- Same as 0012 except for the note rule. Replacing it keeps its grants.
-- p: id (to edit), item_id, work_date, note, link, photo_path. Always for the caller; other keys are ignored.
create or replace function public.save_point_request(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := public.my_staff_id();
  v_id uuid;
  v_work_date date;
  v_month text;
  v_note text := coalesce(btrim(p ->> 'note', E' \t\r\n'), '');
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
  if v_note !~ '\S' and v_item.id <> 'lot_org' then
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
