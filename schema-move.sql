-- תזכורת חד-פעמית, להרגל שזז לשעה אחרת. להריץ אחרי schema-reminders.sql.
-- אפשר להריץ שוב בלי נזק.
-- ====================================================================
begin;

-- ריק = תזכורת קבועה, כמו כל מה שקיים היום
alter table public.reminders add column if not exists only_on date;

-- הרשימה של הלקוח מראה רק את הקבועות. את ההזזה רואים בכרטיס של ההרגל.
create or replace function public.app_get_reminders(p_code text)
returns table (id uuid, what text, why text, at_time time, days int[], skip_if_done boolean, active boolean, by_coach boolean)
language sql security definer set search_path = public as $$
  select r.id, r.what, r.why, r.at_time, r.days, r.skip_if_done, r.active, r.by_coach
  from public.reminders r
  join public.clients c on c.id = r.client_id
  where c.code = lower(trim(p_code)) and r.only_on is null
  order by r.at_time, r.created_at;
$$;

create or replace function public.app_move_reminder(
  p_code text, p_what text, p_why text, p_time time, p_day date
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_client uuid;
  v_what   text := left(trim(coalesce(p_what, '')), 60);
begin
  select id into v_client from public.clients where code = lower(trim(p_code));
  if v_client is null then raise exception 'unknown code'; end if;
  if v_what = '' or p_time is null then raise exception 'bad input'; end if;
  if p_day is null or p_day < public.push_today() or p_day > public.push_today() + 7 then
    raise exception 'bad day';
  end if;

  -- הזזה חדשה מחליפה את הקודמת של אותו הרגל, ומה שעבר זמנו מתנקה
  delete from public.reminders
   where client_id = v_client and only_on is not null
     and (what = v_what or only_on < public.push_today());
  if (select count(*) from public.reminders where client_id = v_client and only_on is not null) >= 5 then
    raise exception 'too many';
  end if;

  insert into public.reminders (client_id, what, why, at_time, only_on)
  values (v_client, v_what, left(trim(coalesce(p_why, '')), 120), p_time, p_day);
end;
$$;
revoke all on function public.app_move_reminder(text, text, text, time, date) from public;
grant execute on function public.app_move_reminder(text, text, text, time, date) to anon;

-- אותה פונקציה בדיוק, ועוד שורה אחת: only_on
create or replace function public.push_due_now()
returns table (endpoint text, p256dh text, auth text, reminder_id uuid, what text, why text)
language sql security definer set search_path = public as $$
  with t as (
    select public.push_today() as d,
           (now() at time zone 'Asia/Jerusalem')::time as clock
  ),
  due as (
    select r.id, r.client_id, r.what, r.why
    from public.reminders r, t
    where r.active
      and r.last_sent_on is distinct from t.d
      and (r.only_on is null or r.only_on = t.d)
      and (cardinality(r.days) = 0 or extract(dow from t.d)::int = any (r.days))
      and r.at_time <= t.clock
      and t.clock - r.at_time < interval '30 minutes'
      and (
        not r.skip_if_done
        or not exists (
          select 1 from public.checkins k
          where k.client_id = r.client_id and k.day = t.d
        )
      )
  )
  select s.endpoint, s.p256dh, s.auth, d.id, d.what, d.why
  from due d
  join public.push_subscriptions s on s.client_id = d.client_id;
$$;

commit;
notify pgrst, 'reload schema';
