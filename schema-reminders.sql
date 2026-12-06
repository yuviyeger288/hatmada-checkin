-- תזכורות עם שעה וסיבה — סכימה
-- להדביק כמו שהוא ב-Supabase: SQL Editor → New query → Run
--
-- הקובץ תוספתי ובטוח להרצה חוזרת. הוא לא נוגע ב-push_subscriptions
-- ולא בפונקציות שהאפליקציה כבר משתמשת בהן, ולכן הצ'ק-אין היומי
-- ממשיך לעבוד בדיוק כמו קודם גם לפני שמריצים אותו.
--
-- להריץ **אחרי** schema-push.sql.
-- ====================================================================

create table if not exists public.reminders (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references public.clients(id) on delete cascade,

  -- מה ולמה. "מה" הוא כותרת ההתראה, "למה" השורה מתחתיה.
  -- "למה" הוא רשות — ריק, ולא null, כדי שהאפליקציה לא תצטרך לבדוק שניהם.
  what       text not null,
  why        text not null default '',

  -- השעה לפי שעון ישראל. בלי אזור זמן בעמודה עצמה: מי שקובע 18:00
  -- מתכוון ל-18:00 אצלו, גם כששעון הקיץ זז.
  at_time    time not null,

  -- אילו ימים, 0 = ראשון ... 6 = שבת, בדיוק כמו extract(dow).
  -- **מערך ריק = כל יום.** זה המצב הנפוץ, ולכן הוא ברירת המחדל.
  days       int[] not null default '{}',

  -- "לא לשלוח אם כבר דיווחתי היום". דלוק על תזכורת המעקב, שעד עכשיו
  -- הייתה מקודדת בתוך פונקציית השליחה, וכבוי על כל השאר: ל"כושר קרבי
  -- ב-18:00" אין שום קשר לשאלה אם הלקוח דיווח — בשעה הזאת הוא עוד לא.
  skip_if_done boolean not null default false,

  active     boolean not null default true,

  -- מי רשם. התזכורת שייכת ללקוח בכל מקרה והוא יכול לכבות ולמחוק אותה;
  -- זה רק כדי שהמסך יוכל להגיד "המלווה רשם", ושהמלווה יראה שכובתה.
  by_coach   boolean not null default false,

  -- "פעם אחת ביום לכל תזכורת". יושב כאן ולא על המכשיר, אחרת שתי
  -- תזכורות באותו יום היו חוסמות אחת את השנייה.
  last_sent_on date,

  created_at timestamptz not null default now()
);

create index if not exists reminders_client_idx on public.reminders(client_id);

-- סגורה בפני המפתח הציבורי, כמו שאר הטבלאות. הגישה של הלקוח היא
-- דרך שלוש הפונקציות שלמטה; הגישה של המלווה היא ישירה, עם הטוקן שלו
-- ותחת המדיניות שבהמשך.
alter table public.reminders enable row level security;

-- ====================================================================
-- הלקוח: שלוש פונקציות לפי קוד, באותו דפוס כמו app_save_checkin.
-- ====================================================================

create or replace function public.app_get_reminders(p_code text)
returns table (
  id uuid,
  what text,
  why text,
  at_time time,
  days int[],
  skip_if_done boolean,
  active boolean,
  by_coach boolean
)
language sql security definer set search_path = public as $$
  select r.id, r.what, r.why, r.at_time, r.days, r.skip_if_done, r.active, r.by_coach
  from public.reminders r
  join public.clients c on c.id = r.client_id
  where c.code = lower(trim(p_code))
  order by r.at_time, r.created_at;
$$;

-- p_id ריק = תזכורת חדשה. p_id מלא = עדכון, ורק אם השורה באמת
-- של הלקוח הזה — אחרת קוד אחד היה יכול לערוך תזכורת של לקוח אחר.
create or replace function public.app_save_reminder(
  p_code   text,
  p_id     uuid,
  p_what   text,
  p_why    text,
  p_time   time,
  p_days   int[],
  p_skip   boolean,
  p_active boolean
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_client uuid;
  v_what   text := nullif(trim(coalesce(p_what, '')), '');
  v_why    text := trim(coalesce(p_why, ''));
  v_days   int[] := coalesce(p_days, '{}');
  v_id     uuid;
begin
  select id into v_client from public.clients where code = lower(trim(p_code));
  if v_client is null then
    raise exception 'unknown code';
  end if;

  if v_what is null then
    raise exception 'no what';
  end if;

  -- הטקסט נכנס לכותרת של התראה, ושם ממילא נחתך. חוסם גם ניפוח של הטבלה.
  if length(v_what) > 60 or length(v_why) > 120 then
    raise exception 'too long';
  end if;

  if p_time is null then
    raise exception 'no time';
  end if;

  -- מערך ריק = כל יום. כל ערך אחר חייב להיות יום אמיתי.
  if exists (select 1 from unnest(v_days) d where d < 0 or d > 6) then
    raise exception 'bad day';
  end if;

  -- מיון וייחוד, כדי שהמסך לא יצטרך לעשות את זה ושההשוואה תהיה יציבה
  select coalesce(array_agg(distinct d order by d), '{}') into v_days
  from unnest(v_days) d;

  if p_id is null then
    -- תקרה. הפונקציה מוענקת ל-anon ונשענת על קוד לקוח בלבד,
    -- ולכן בלי תקרה אפשר למלא את הטבלה עם קוד אחד תקף.
    if (select count(*) from public.reminders where client_id = v_client) >= 10 then
      raise exception 'too many';
    end if;

    insert into public.reminders (client_id, what, why, at_time, days, skip_if_done, active)
    values (v_client, v_what, v_why, p_time, v_days,
            coalesce(p_skip, false), coalesce(p_active, true))
    returning id into v_id;
    return v_id;
  end if;

  update public.reminders
     set what         = v_what,
         why          = v_why,
         at_time      = p_time,
         days         = v_days,
         skip_if_done = coalesce(p_skip, false),
         active       = coalesce(p_active, true)
   where id = p_id and client_id = v_client
  returning id into v_id;

  if v_id is null then
    raise exception 'unknown reminder';
  end if;
  return v_id;
end;
$$;

create or replace function public.app_delete_reminder(p_code text, p_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare v_client uuid;
begin
  select id into v_client from public.clients where code = lower(trim(p_code));
  if v_client is null then
    raise exception 'unknown code';
  end if;
  delete from public.reminders where id = p_id and client_id = v_client;
end;
$$;

grant execute on function public.app_get_reminders(text) to anon;
grant execute on function public.app_save_reminder(text, uuid, text, text, time, int[], boolean, boolean) to anon;
grant execute on function public.app_delete_reminder(text, uuid) to anon;

-- ====================================================================
-- ביטול מנוי המכשיר, ביציאה מהחשבון
--
-- בלי זה מכשיר שיצא מהחשבון ממשיך לקבל את התזכורות של הלקוח שיצא —
-- מה שרשום ב-CLAUDE.md כפתוח מ-25-11, וכאן זה נסגר, כי מהרגע שיש
-- כמה תזכורות ליום הדליפה הזאת גדולה יותר.
--
-- מוחקת לפי הכתובת של המכשיר ולא לפי קוד, כי זה בדיוק מה שהדפדפן
-- מחזיק ביד באותו רגע, וכך אין צורך בקוד תקף כדי להתנתק. כתובת
-- המכשיר היא מחרוזת ארוכה ואקראית מהשירות עצמו, והפעולה היחידה
-- שאפשר לעשות איתה כאן היא למחוק אותה.
-- ====================================================================

create or replace function public.app_forget_push(p_endpoint text)
returns void
language sql security definer set search_path = public as $$
  delete from public.push_subscriptions
   where endpoint = trim(coalesce(p_endpoint, ''))
     and trim(coalesce(p_endpoint, '')) <> '';
$$;

grant execute on function public.app_forget_push(text) to anon, authenticated;

-- ====================================================================
-- המלווה: בלי פונקציה חדשה.
--
-- דף הניהול קורא וכותב בטבלה ישירות עם הטוקן של המחובר, ומדיניות
-- RLS היא שמגבילה אותו ללקוחות שלו — אותו מנגנון כמו client_summary.
-- ההרשאה נבדקת במסד ולא בדפדפן.
--
-- לקוח שמחובר עם שם משתמש הוא authenticated אבל אינו מלווה, ולכן
-- me_coach_id() שלו ריק והמדיניות דוחה אותו. הוא מגיע דרך הפונקציות
-- למעלה, עם הקוד שלו. זה מכוון.
-- ====================================================================

drop policy if exists reminders_coach on public.reminders;
create policy reminders_coach on public.reminders
  for all to authenticated
  using (
    exists (
      select 1 from public.clients c
      where c.id = reminders.client_id
        and (c.coach_id = public.me_coach_id() or public.me_is_admin())
    )
  )
  with check (
    exists (
      select 1 from public.clients c
      where c.id = reminders.client_id
        and (c.coach_id = public.me_coach_id() or public.me_is_admin())
    )
  );

grant select, insert, update, delete on public.reminders to authenticated;

-- ====================================================================
-- השולח: מה בשל עכשיו.
--
-- כל ההחלטות יושבות כאן, צמוד לנתונים, ולא אצל השולח — בדיוק כמו
-- ש-push_due_today עשתה עד עכשיו. מה שהשתנה הוא שהשעה כבר לא מקודדת
-- בפונקציה: כל תזכורת נושאת את שלה, והפונקציה הזאת היא שמחליטה.
--
-- חלון ההשלמה הוא חצי שעה: אם הרצה אחת של התזמון נפלה, התזכורת
-- עדיין תצא באיחור קטן. ולא יותר מזה — אחרת תזכורת שנרשמה ב-20:00
-- לשעה 6:00 בבוקר הייתה מצלצלת מיד.
-- ====================================================================

create or replace function public.push_due_now()
returns table (
  endpoint text,
  p256dh text,
  auth text,
  reminder_id uuid,
  what text,
  why text
)
language sql security definer set search_path = public as $$
  with t as (
    -- יום אחד ושעה אחת לכל השאילתה. התאריך מגיע מ-push_today(), כדי
    -- שלא תהיה הגדרה שנייה ל"היום" שתוכל להיגרר ממנה.
    select public.push_today() as d,
           (now() at time zone 'Asia/Jerusalem')::time as clock
  ),
  due as (
    select r.id, r.client_id, r.what, r.why
    from public.reminders r, t
    where r.active
      and r.last_sent_on is distinct from t.d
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

-- נרשם אחרי שליחה מוצלחת. מכאן מגיעה ההבטחה של פעם אחת ביום לכל תזכורת.
create or replace function public.push_mark_reminder_sent(p_reminder uuid)
returns void
language sql security definer set search_path = public as $$
  update public.reminders
     set last_sent_on = public.push_today()
   where id = p_reminder;
$$;

-- התזכורות של לקוח אחד, לכפתור הבדיקה בדף הצוות. בכוונה בלי תנאי
-- השעה ובלי תנאי "כבר נשלח": בדיקה נשלחת גם ב-10 בבוקר, אחרת אי
-- אפשר לבדוק. מחזירה את התזכורת הפעילה הראשונה בלבד — בדיקה היא
-- התראה אחת, לא מטח.
create or replace function public.push_sample_for(p_client uuid)
returns table (what text, why text)
language sql security definer set search_path = public as $$
  select r.what, r.why
  from public.reminders r
  where r.client_id = p_client and r.active
  order by r.at_time, r.created_at
  limit 1;
$$;

-- ⚠ חייב להיות גם anon וגם authenticated, ולא רק public — אותה
-- מלכודת שמתועדת ב-schema-push.sql: Supabase מעניק EXECUTE ישירות
-- לשני התפקידים על כל פונקציה חדשה בסכימה public, וביטול ההרשאה של
-- PUBLIC לא נוגע בהענקה הזאת. בלי השורות האלה push_due_now הייתה
-- מחזירה למפתח הציבורי את כתובות המכשירים ואת מפתחות ההצפנה שלהם.
revoke all on function public.push_due_now()                  from anon, authenticated, public;
revoke all on function public.push_mark_reminder_sent(uuid)    from anon, authenticated, public;
revoke all on function public.push_sample_for(uuid)            from anon, authenticated, public;

grant execute on function public.push_due_now()                to service_role;
grant execute on function public.push_mark_reminder_sent(uuid) to service_role;
grant execute on function public.push_sample_for(uuid)         to service_role;

-- ====================================================================
-- תזכורת המעקב, שעד עכשיו הייתה מקודדת בתוך פונקציית השליחה
--
-- היא מעולם לא נשלחה (אין מפתחות VAPID), ולכן אין כאן מה לשמר —
-- מה שמרוויחים זה שהיא ניתנת לשינוי כמו כל השאר: שם, שעה, או כיבוי.
-- מוגן מפני הרצה חוזרת: לקוח שכבר יש לו תזכורת עם skip_if_done
-- לא מקבל שנייה.
-- ====================================================================

insert into public.reminders (client_id, what, why, at_time, days, skip_if_done, active)
select c.id, 'מעקב אימונים', '', time '21:00', '{}', true, true
from public.clients c
where not exists (
  select 1 from public.reminders r
  where r.client_id = c.id and r.skip_if_done
);

-- ====================================================================
-- לראות שזה עובד
-- ====================================================================

-- התזכורות של כל לקוח:
--   select c.first_name, r.at_time, r.days, r.what, r.active, r.by_coach
--     from public.reminders r join public.clients c on c.id = r.client_id
--    order by c.first_name, r.at_time;

-- מה בשל ברגע זה (מחזיר שורות רק אם יש מכשיר רשום):
--   select reminder_id, what, why from public.push_due_now();

-- להחזיר תזכורת שנשלחה היום למצב "לא נשלחה", לבדיקה חוזרת:
--   update public.reminders set last_sent_on = null where id = '<id>';
