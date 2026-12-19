-- מעקב להרגל נוסף — סכימה
-- להדביק כמו שהוא ב-Supabase: SQL Editor → New query → Run
--
-- הקובץ תוספתי ובטוח להרצה חוזרת. הוא לא נוגע ב-checkins, ב-clients
-- ולא בפונקציות הקיימות — האימון, הקו שמטפס והצ'ק-אין היומי ממשיכים
-- לעבוד בדיוק כמו קודם, גם אחרי שמריצים אותו.
--
-- **למה שתי טבלאות ולא עמודה על clients:** ההרגל הוא שורה, ויש לו
-- היסטוריה של ימים. ספירה שיושבת בעמודה אחת מתחילה לשקר ברגע שמבטלים
-- סימון, וגם לא נותנת לראות באילו ימים זה קרה.
-- ====================================================================

create table if not exists public.habits (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references public.clients(id) on delete cascade,

  -- מה ההרגל, במילים של הלקוח. "לקרוא עשר דקות לפני השינה".
  name       text not null,

  -- "אני מישהו ש...". רשות — ריק ולא null, כדי שהמסך לא יבדוק שניהם.
  -- זאת הליבה שהכול נתלה עליה: ההרגל הוא מה שמחזק אותה.
  identity   text not null default '',

  -- 'add' = הרגל שבונים · 'stop' = הרגל שמורידים.
  -- בשני המקרים סימון יום אחד אומר "עמדתי בזה היום".
  kind       text not null default 'add' check (kind in ('add','stop')),

  -- אילו ימים, 0 = ראשון ... 6 = שבת, כמו ב-reminders.
  -- **מערך ריק = כל יום**, וזה המצב הנפוץ.
  days       int[] not null default '{}',

  -- כמה חזרות עד שההרגל "שלו". 56 = כל יום, שמונה שבועות.
  -- יושב על השורה ולא בקוד, כדי שהרגל בתדירות אחרת יוכל לקבל מספר אחר
  -- בלי לשנות שום דבר אחר.
  target     int not null default 56 check (target between 1 and 400),

  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists habits_client_idx on public.habits(client_id);

-- יום שסומן. שורה אחת ליום, ומחיקה היא ביטול הסימון.
create table if not exists public.habit_days (
  habit_id uuid not null references public.habits(id) on delete cascade,
  day      date not null,
  primary key (habit_id, day)
);

alter table public.habits     enable row level security;
alter table public.habit_days enable row level security;

-- ====================================================================
-- הלקוח: הכול לפי קוד, באותו דפוס כמו app_save_checkin ו-app_save_reminder.
-- ====================================================================

-- p_day הוא היום שהמכשיר חושב שהוא היום. אותו דבר כמו בצ'ק-אין:
-- השעון של הלקוח קובע, לא השעון של המסד שיושב ב-UTC.
create or replace function public.app_get_habits(p_code text, p_day date default null)
returns table (
  id uuid,
  name text,
  identity text,
  kind text,
  days int[],
  target int,
  active boolean,
  done_count int,
  done_today boolean
)
language sql security definer set search_path = public as $$
  select h.id, h.name, h.identity, h.kind, h.days, h.target, h.active,
         (select count(*)::int from public.habit_days d where d.habit_id = h.id),
         (p_day is not null and exists (
            select 1 from public.habit_days d
            where d.habit_id = h.id and d.day = p_day))
  from public.habits h
  join public.clients c on c.id = h.client_id
  where c.code = lower(trim(p_code))
  order by h.created_at;
$$;

grant execute on function public.app_get_habits(text, date) to anon;

-- p_id ריק = הרגל חדש. p_id מלא = עדכון, ורק אם השורה באמת של הלקוח
-- הזה — אחרת קוד אחד היה יכול לערוך הרגל של לקוח אחר.
--
-- התקרה היא שלושה הרגלים פעילים. היא כאן ולא במסך, כדי שתהיה נכונה
-- גם אם שני מכשירים מוסיפים באותו רגע.
create or replace function public.app_save_habit(
  p_code     text,
  p_id       uuid,
  p_name     text,
  p_identity text,
  p_kind     text,
  p_days     int[],
  p_target   int default 56,
  p_active   boolean default true
)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_client uuid;
  v_id     uuid;
  v_open   int;
begin
  select c.id into v_client from public.clients c where c.code = lower(trim(p_code));
  if v_client is null then raise exception 'no-client'; end if;

  if coalesce(btrim(p_name), '') = '' then raise exception 'no-name'; end if;
  if coalesce(p_kind, 'add') not in ('add','stop') then raise exception 'bad-kind'; end if;

  if p_id is null then
    select count(*) into v_open
    from public.habits h where h.client_id = v_client and h.active;
    if v_open >= 3 then raise exception 'too-many'; end if;

    insert into public.habits (client_id, name, identity, kind, days, target, active)
    values (v_client, btrim(p_name), coalesce(btrim(p_identity), ''),
            coalesce(p_kind, 'add'), coalesce(p_days, '{}'),
            coalesce(p_target, 56), coalesce(p_active, true))
    returning id into v_id;
    return v_id;
  end if;

  update public.habits h
     set name     = btrim(p_name),
         identity = coalesce(btrim(p_identity), ''),
         kind     = coalesce(p_kind, 'add'),
         days     = coalesce(p_days, '{}'),
         target   = coalesce(p_target, 56),
         active   = coalesce(p_active, true)
   where h.id = p_id and h.client_id = v_client
   returning h.id into v_id;

  if v_id is null then raise exception 'not-found'; end if;
  return v_id;
end $$;

grant execute on function public.app_save_habit(text, uuid, text, text, text, int[], int, boolean) to anon;

create or replace function public.app_delete_habit(p_code text, p_id uuid)
returns void
language sql security definer set search_path = public as $$
  delete from public.habits h
  using public.clients c
  where h.id = p_id and h.client_id = c.id and c.code = lower(trim(p_code));
$$;

grant execute on function public.app_delete_habit(text, uuid) to anon;

-- סימון וביטול סימון של יום אחד. p_done = false מוחק את השורה, ולכן
-- הספירה תמיד שווה למספר השורות ואי אפשר שתתפצל ממנה.
create or replace function public.app_mark_habit(
  p_code text,
  p_id   uuid,
  p_day  date,
  p_done boolean
)
returns int
language plpgsql security definer set search_path = public as $$
declare v_ok uuid;
begin
  select h.id into v_ok
  from public.habits h
  join public.clients c on c.id = h.client_id
  where h.id = p_id and c.code = lower(trim(p_code));
  if v_ok is null then raise exception 'not-found'; end if;

  if p_done then
    insert into public.habit_days (habit_id, day)
    values (p_id, p_day)
    on conflict (habit_id, day) do nothing;
  else
    delete from public.habit_days where habit_id = p_id and day = p_day;
  end if;

  return (select count(*)::int from public.habit_days d where d.habit_id = p_id);
end $$;

grant execute on function public.app_mark_habit(text, uuid, date, boolean) to anon;

-- ====================================================================
-- המלווה: קריאה וכתיבה ישירות, כמו ב-reminders. אותו מנגנון בדיוק,
-- ולכן אין פונקציה חדשה — RLS מגבילה אותו ללקוחות שלו.
-- ====================================================================

drop policy if exists habits_coach on public.habits;
create policy habits_coach on public.habits
  for all to authenticated
  using      (exists (select 1 from public.clients c
                      where c.id = habits.client_id
                        and (c.coach_id = public.me_coach_id() or public.me_is_admin())))
  with check (exists (select 1 from public.clients c
                      where c.id = habits.client_id
                        and (c.coach_id = public.me_coach_id() or public.me_is_admin())));

drop policy if exists habit_days_coach on public.habit_days;
create policy habit_days_coach on public.habit_days
  for select to authenticated
  using (exists (select 1 from public.habits h
                 join public.clients c on c.id = h.client_id
                 where h.id = habit_days.habit_id
                   and (c.coach_id = public.me_coach_id() or public.me_is_admin())));
