-- דף הניהול: שם ההרגל הראשוני, שם המשתמש, ומה שמור למנהל
-- להריץ ב-SQL Editor אחרי כל שאר קבצי הסכימה. אפשר להריץ שוב בלי נזק.
-- האתר שלפני השינוי ממשיך לעבוד גם אחרי ההרצה.
-- ====================================================================

begin;

-- ריק = "אימון". כך לקוח קיים לא רואה שום הבדל.
alter table public.clients
  add column if not exists habit_name text not null default '',
  add column if not exists login_name text;

-- לתצוגה בלבד, ולפי המשתמש שכבר מחובר לשורה. אף פעם לא הפוך:
-- לקוח לא מחובר למשתמש לפי כתובת.
update public.clients c
   set login_name = split_part(u.email, '@', 1)
  from auth.users u
 where u.id = c.user_id
   and u.email like '%@hatmada.local'
   and c.login_name is null;

-- drop ואז create, כי עמודות ההחזרה משתנות
drop function if exists public.app_get_client(text);
create function public.app_get_client(p_code text)
returns table (
  first_name text,
  start_date date,
  weekly_target int,
  program_weeks int,
  identity_sentence text,
  destination text,
  habit_name text
)
language sql security definer set search_path = public as $$
  select c.first_name, c.start_date, c.weekly_target, c.program_weeks,
         c.identity_sentence, c.destination, c.habit_name
  from public.clients c
  where c.code = lower(trim(p_code));
$$;
grant execute on function public.app_get_client(text) to anon, authenticated;

-- ====================================================================
-- "רק למנהל". clients_update_own מתירה למלווה לעדכן את השורות של
-- הלקוחות שלו, ומדיניות לא יודעת להבחין בין עמודות. הטריגר כן:
-- מלווה רגיל משנה את open_tasks ולא שום דבר אחר.
-- השרת ועורך ה-SQL רצים בלי משתמש מחובר, ולכן אינם מושפעים.
-- ====================================================================
create or replace function public.clients_guard()
returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and not public.me_is_admin()
     and (to_jsonb(new) - 'open_tasks') is distinct from (to_jsonb(old) - 'open_tasks')
  then
    raise exception 'admin-only' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists clients_guard on public.clients;
create trigger clients_guard
  before update on public.clients
  for each row execute function public.clients_guard();

-- לשונית ההרגלים קוראת ישירות. המדיניות כבר קיימת ב-schema-habits.sql.
grant select on public.habits, public.habit_days to authenticated;

commit;

-- שה-API יכיר את העמודות והפונקציה החדשות מיד
notify pgrst, 'reload schema';
