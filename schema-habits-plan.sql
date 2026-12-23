-- בונה התוכנית להרגל — ארבעת שדות התוכנית
-- להדביק כמו שהוא ב-Supabase: SQL Editor → New query → Run
--
-- להריץ **אחרי** schema-habits.sql. תוספתי ובטוח להרצה חוזרת.
-- הטבלאות, הסימונים והספירות לא נוגעים — רק נוספים ארבעה שדות טקסט
-- ושתי הפונקציות נבנות מחדש כדי להכיר אותם.
-- ====================================================================

alter table public.habits
  add column if not exists when_where  text not null default '',
  add column if not exists anchor      text not null default '',
  add column if not exists environment text not null default '',
  add column if not exists starter     text not null default '';

-- ====================================================================
-- app_get_habits — טיפוס ההחזרה משתנה, ולכן drop ולא create or replace.
-- ====================================================================

drop function if exists public.app_get_habits(text, date);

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
  done_today boolean,
  when_where text,
  anchor text,
  environment text,
  starter text
)
language sql security definer set search_path = public as $$
  select h.id, h.name, h.identity, h.kind, h.days, h.target, h.active,
         (select count(*)::int from public.habit_days d where d.habit_id = h.id),
         (p_day is not null and exists (
            select 1 from public.habit_days d
            where d.habit_id = h.id and d.day = p_day)),
         h.when_where, h.anchor, h.environment, h.starter
  from public.habits h
  join public.clients c on c.id = h.client_id
  where c.code = lower(trim(p_code))
  order by h.created_at;
$$;

grant execute on function public.app_get_habits(text, date) to anon;

-- ====================================================================
-- app_save_habit — ארבעה פרמטרים נוספים בסוף, וברירת המחדל שלהם null
-- ולא מחרוזת ריקה. **זה ההבדל בין להשאיר לבד לבין למחוק.**
-- PostgREST משמיט פרמטר שלא נשלח, ואז ברירת המחדל תופסת — כלומר
-- קריאה בת שמונה פרמטרים (מסך העריכה, שמשנה שם או ימים) היתה
-- מוחקת את כל ארבעת השדות של התוכנית, בלי שגיאה ובלי דרך חזרה.
-- עכשיו העדכון שומר את הערך הקיים, ומחרוזת ריקה מפורשת כן מנקה.
--
-- **drop של החתימה הישנה, ולא רק create or replace.** רשימת פרמטרים
-- אחרת יוצרת פונקציה שנייה ולא מחליפה את הראשונה, ואז PostgREST עומד
-- מול שתי עמימות ובוחר אחת מהן.
-- ====================================================================

drop function if exists public.app_save_habit(text, uuid, text, text, text, int[], int, boolean);

create or replace function public.app_save_habit(
  p_code        text,
  p_id          uuid,
  p_name        text,
  p_identity    text,
  p_kind        text,
  p_days        int[],
  p_target      int     default 56,
  p_active      boolean default true,
  p_when_where  text    default null,
  p_anchor      text    default null,
  p_environment text    default null,
  p_starter     text    default null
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

    insert into public.habits
      (client_id, name, identity, kind, days, target, active,
       when_where, anchor, environment, starter)
    values
      (v_client, btrim(p_name), coalesce(btrim(p_identity), ''),
       coalesce(p_kind, 'add'), coalesce(p_days, '{}'),
       coalesce(p_target, 56), coalesce(p_active, true),
       coalesce(btrim(p_when_where), ''), coalesce(btrim(p_anchor), ''),
       coalesce(btrim(p_environment), ''), coalesce(btrim(p_starter), ''))
    returning id into v_id;
    return v_id;
  end if;

  update public.habits h
     set name        = btrim(p_name),
         identity    = coalesce(btrim(p_identity), ''),
         kind        = coalesce(p_kind, 'add'),
         days        = coalesce(p_days, '{}'),
         target      = coalesce(p_target, 56),
         active      = coalesce(p_active, true),
         when_where  = coalesce(btrim(p_when_where), h.when_where),
         anchor      = coalesce(btrim(p_anchor), h.anchor),
         environment = coalesce(btrim(p_environment), h.environment),
         starter     = coalesce(btrim(p_starter), h.starter)
   where h.id = p_id and h.client_id = v_client
   returning h.id into v_id;

  if v_id is null then raise exception 'not-found'; end if;
  return v_id;
end $$;

grant execute on function public.app_save_habit(
  text, uuid, text, text, text, int[], int, boolean, text, text, text, text) to anon;
