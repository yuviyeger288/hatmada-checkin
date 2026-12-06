-- בדיקות לתזכורות — מי בשל, מי לא, ומה נדחה
--
-- **כל העבודה בתוך בלוק DO אחד, ששני לקוחות הבדיקה שהוא יוצר נמחקים
-- בסופו.** המחיקה מגלגלת איתה (on delete cascade) את התזכורות, את
-- הדיווחים ואת המנוי שנוצרו כאן, ולכן לא נשאר שום דבר. ואם הבלוק
-- נופל באמצע — הצהרה אחת היא טרנזקציה אחת, אז גם מה שנוצר לפני
-- הנפילה מתגלגל אחורה. לא נוגעים בנתונים של אף לקוח אמיתי.
--
-- להריץ אחרי schema-reminders.sql, ב-SQL Editor, כמו שהוא.
-- התוצאה היא טבלה, והכשלונות בראשה. עמודת failures_total אומרת כמה.
-- ====================================================================

drop table if exists t_result;

create temp table t_result (
  n     int generated always as identity,
  test  text,
  got   text,
  want  text,
  ok    boolean
);

do $$
declare
  v_client  uuid;
  v_other   uuid;
  v_ep      text := 'https://push.invalid/endpoint-for-reminders-test';
  v_now     time := (now() at time zone 'Asia/Jerusalem')::time;
  v_today   date := public.push_today();
  v_dow     int  := extract(dow from public.push_today())::int;
  v_notdow  int  := (extract(dow from public.push_today())::int + 3) % 7;
  v_id      uuid;
  v_got     int;
  c         record;
begin
  /* חלק מהמקרים מזיזים את השעה חצי שעה אחורה או קדימה, ובקצוות היום
     זה עובר חצות ומשנה את מה שנבדק. הבדיקה אומרת זאת במקום לשקר. */
  if v_now < time '01:00' or v_now > time '23:00' then
    insert into t_result (test, got, want, ok) values
      ('השעה המקומית בקצה היום — הבדיקה לא רצה', v_now::text, '01:00–23:00', false);
    return;
  end if;

  -- לקוח בדיקה, ולקוח שני כדי לבדוק בידוד
  insert into public.clients (code, first_name, start_date)
  values ('zz' || substr(md5(random()::text), 1, 4), 'בדיקה', current_date)
  returning id into v_client;

  insert into public.clients (code, first_name, start_date)
  values ('zz' || substr(md5(random()::text), 1, 4), 'בדיקה ב', current_date)
  returning id into v_other;

  insert into public.push_subscriptions (client_id, endpoint, p256dh, auth)
  values (v_client, v_ep, 'test-p256dh', 'test-auth');

  -- ========== מי בשל ==========
  for c in
    select * from (values
      ('בשלה עכשיו',                      -5,  '{}'::int[], true,  false, null::date, 1),
      ('היום נמצא ברשימת הימים',          -5,  null,        true,  false, null,       1),
      ('יום אחר — לא בשלה',               -5,  null,        true,  false, null,       0),
      ('כבויה — לא בשלה',                 -5,  '{}'::int[], false, false, null,       0),
      ('כבר נשלחה היום',                  -5,  '{}'::int[], true,  false, null,       0),
      ('נשלחה אתמול — בשלה שוב',          -5,  '{}'::int[], true,  false, null,       1),
      ('השעה עוד לא הגיעה',               30,  '{}'::int[], true,  false, null,       0),
      ('עשרים דקות באיחור — חלון ההשלמה', -20, '{}'::int[], true,  false, null,       1),
      ('ארבעים וחמש דקות — מחוץ לחלון',   -45, '{}'::int[], true,  false, null,       0)
    ) as x(label, shift, days, active, skip, sent, want)
  loop
    delete from public.reminders where client_id in (v_client, v_other);

    insert into public.reminders
      (client_id, what, why, at_time, days, skip_if_done, active, last_sent_on)
    values (
      v_client, 'בדיקה', '',
      v_now + (c.shift || ' minutes')::interval,
      case
        when c.label = 'היום נמצא ברשימת הימים' then array[v_dow]
        when c.label = 'יום אחר — לא בשלה'      then array[v_notdow]
        else coalesce(c.days, '{}'::int[])
      end,
      c.skip,
      c.active,
      case
        when c.label = 'כבר נשלחה היום'         then v_today
        when c.label = 'נשלחה אתמול — בשלה שוב' then v_today - 1
        else null
      end
    );

    select count(*) into v_got
    from public.push_due_now() d where d.endpoint = v_ep;

    insert into t_result (test, got, want, ok)
    values (c.label, v_got::text, c.want::text, v_got = c.want);
  end loop;

  -- ========== "רק אם לא דיווח" ==========
  delete from public.reminders where client_id = v_client;
  delete from public.checkins   where client_id = v_client;

  insert into public.reminders (client_id, what, at_time, days, skip_if_done)
  values (v_client, 'מעקב אימונים', v_now - interval '5 minutes', '{}', true);

  select count(*) into v_got from public.push_due_now() d where d.endpoint = v_ep;
  insert into t_result (test, got, want, ok)
  values ('skip_if_done ובלי דיווח — בשלה', v_got::text, '1', v_got = 1);

  insert into public.checkins (client_id, day, attended) values (v_client, v_today, 'yes');
  select count(*) into v_got from public.push_due_now() d where d.endpoint = v_ep;
  insert into t_result (test, got, want, ok)
  values ('skip_if_done ואחרי דיווח — לא בשלה', v_got::text, '0', v_got = 0);

  -- ותזכורת רגילה כן יוצאת גם אחרי שדיווח. זה כל העניין של הדגל.
  update public.reminders set skip_if_done = false where client_id = v_client;
  select count(*) into v_got from public.push_due_now() d where d.endpoint = v_ep;
  insert into t_result (test, got, want, ok)
  values ('בלי הדגל, אחרי דיווח — בשלה בכל זאת', v_got::text, '1', v_got = 1);

  delete from public.checkins where client_id = v_client;

  -- ========== הסימון ==========
  select id into v_id from public.reminders where client_id = v_client limit 1;
  perform public.push_mark_reminder_sent(v_id);
  select count(*) into v_got from public.push_due_now() d where d.endpoint = v_ep;
  insert into t_result (test, got, want, ok)
  values ('אחרי הסימון — לא בשלה שוב היום', v_got::text, '0', v_got = 0);

  -- ========== הטקסט שחוזר לשולח ==========
  delete from public.reminders where client_id = v_client;
  insert into public.reminders (client_id, what, why, at_time, days)
  values (v_client, 'כושר קרבי', 'כדי לישון טוב', v_now - interval '5 minutes', '{}');

  insert into t_result (test, got, want, ok)
  select 'השולח מקבל את מה ולמה', d.what || ' / ' || d.why,
         'כושר קרבי / כדי לישון טוב',
         d.what = 'כושר קרבי' and d.why = 'כדי לישון טוב'
  from public.push_due_now() d where d.endpoint = v_ep;

  -- ========== מה שהפונקציות של הלקוח דוחות ==========
  delete from public.reminders where client_id in (v_client, v_other);

  begin
    perform public.app_save_reminder(
      (select code from public.clients where id = v_client),
      null, 'בדיקה', '', time '07:00', array[7], false, true);
    insert into t_result (test, got, want, ok) values ('יום 7 נדחה', 'עבר', 'נדחה', false);
  exception when others then
    insert into t_result (test, got, want, ok) values ('יום 7 נדחה', 'נדחה', 'נדחה', true);
  end;

  begin
    perform public.app_save_reminder(
      (select code from public.clients where id = v_client),
      null, '   ', '', time '07:00', '{}', false, true);
    insert into t_result (test, got, want, ok) values ('טקסט ריק נדחה', 'עבר', 'נדחה', false);
  exception when others then
    insert into t_result (test, got, want, ok) values ('טקסט ריק נדחה', 'נדחה', 'נדחה', true);
  end;

  begin
    perform public.app_save_reminder(
      (select code from public.clients where id = v_client),
      null, repeat('א', 61), '', time '07:00', '{}', false, true);
    insert into t_result (test, got, want, ok) values ('טקסט ארוך מדי נדחה', 'עבר', 'נדחה', false);
  exception when others then
    insert into t_result (test, got, want, ok) values ('טקסט ארוך מדי נדחה', 'נדחה', 'נדחה', true);
  end;

  -- תקרה של עשר
  for v_got in 1..10 loop
    perform public.app_save_reminder(
      (select code from public.clients where id = v_client),
      null, 'בדיקה ' || v_got, '', time '07:00', '{}', false, true);
  end loop;
  select count(*) into v_got from public.reminders where client_id = v_client;
  insert into t_result (test, got, want, ok)
  values ('עשר נשמרו', v_got::text, '10', v_got = 10);

  begin
    perform public.app_save_reminder(
      (select code from public.clients where id = v_client),
      null, 'אחת עשרה', '', time '07:00', '{}', false, true);
    insert into t_result (test, got, want, ok) values ('האחת-עשרה נדחתה', 'עברה', 'נדחתה', false);
  exception when others then
    insert into t_result (test, got, want, ok) values ('האחת-עשרה נדחתה', 'נדחתה', 'נדחתה', true);
  end;

  -- שבעה ימים: הפונקציה שומרת מה שנתנו לה, והאפליקציה היא שמנרמלת
  -- לריק. כאן נבדק רק שהמיון והייחוד עובדים.
  delete from public.reminders where client_id = v_client;
  v_id := public.app_save_reminder(
    (select code from public.clients where id = v_client),
    null, 'בדיקה', '', time '07:00', array[3,1,1,5], false, true);
  insert into t_result (test, got, want, ok)
  select 'הימים ממוינים ובלי כפילות', r.days::text, '{1,3,5}', r.days = array[1,3,5]
  from public.reminders r where r.id = v_id;

  -- ========== בידוד בין לקוחות ==========
  begin
    perform public.app_save_reminder(
      (select code from public.clients where id = v_other),
      v_id, 'גנוב', '', time '07:00', '{}', false, true);
    insert into t_result (test, got, want, ok)
    values ('קוד אחר לא עורך תזכורת של לקוח', 'ערך', 'נדחה', false);
  exception when others then
    insert into t_result (test, got, want, ok)
    values ('קוד אחר לא עורך תזכורת של לקוח', 'נדחה', 'נדחה', true);
  end;

  perform public.app_delete_reminder(
    (select code from public.clients where id = v_other), v_id);
  select count(*) into v_got from public.reminders where id = v_id;
  insert into t_result (test, got, want, ok)
  values ('קוד אחר לא מוחק תזכורת של לקוח', v_got::text, '1', v_got = 1);

  select count(*) into v_got
  from public.app_get_reminders((select code from public.clients where id = v_other));
  insert into t_result (test, got, want, ok)
  values ('ולא רואה אותה בכלל', v_got::text, '0', v_got = 0);

  -- ========== ביטול מנוי המכשיר ==========
  perform public.app_forget_push(v_ep);
  select count(*) into v_got from public.push_subscriptions where endpoint = v_ep;
  insert into t_result (test, got, want, ok)
  values ('app_forget_push הסירה את המכשיר', v_got::text, '0', v_got = 0);

  perform public.app_forget_push('   ');
  insert into t_result (test, got, want, ok) values ('כתובת ריקה לא מפילה', 'עבר', 'עבר', true);

  -- ========== ניקוי ==========
  -- המחיקה מגלגלת איתה את התזכורות, הדיווחים והמנוי של שני אלה.
  delete from public.clients where id in (v_client, v_other);
end $$;

select case when ok then 'ok' else 'FAIL' end as result,
       test, got, want,
       (select count(*) from t_result where not ok) as failures_total,
       (select count(*) from t_result)              as checks_total
from t_result order by ok, n;
