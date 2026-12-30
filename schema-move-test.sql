-- בדיקת schema-move.sql. מסתיימת תמיד בשגיאה, וזה מה שמבטל את הנתונים.
-- הצלחה: RESULT: 0 FAIL
do $test$
declare
  v_client uuid; v_code text := 'zz' || substr(md5(random()::text), 1, 10);
  v_now time := (now() at time zone 'Asia/Jerusalem')::time; d date := public.push_today();
  v_out text := ''; v_fail int := 0; n int; t record;
begin
  insert into public.clients (code, first_name, start_date) values (v_code, 'לקוח בדיקה', d) returning id into v_client;
  insert into public.push_subscriptions (client_id, endpoint, p256dh, auth) values (v_client, 'https://example.invalid/' || v_code, 'x', 'x');
  insert into public.reminders (client_id, what, at_time) values (v_client, 'קבועה', v_now);

  perform public.app_move_reminder(v_code, 'אימון', 'בחוף', v_now, d + 1);
  for t in select * from (values
    ('tomorrow_not_due', 'select count(*) from public.push_due_now() p join public.reminders r on r.id = p.reminder_id where r.client_id = $1 and r.only_on is not null', 0),
    ('regular_still_due', 'select count(*) from public.push_due_now() p join public.reminders r on r.id = p.reminder_id where r.client_id = $1 and r.only_on is null', 1)
  ) as x(name, q, want) loop
    execute t.q into n using v_client;
    if n = t.want then v_out := v_out || E'\nok   ' || t.name; else v_fail := v_fail + 1; v_out := v_out || E'\nFAIL ' || t.name || ' ' || n; end if;
  end loop;

  perform public.app_move_reminder(v_code, 'אימון', 'במכון', v_now, d);
  for t in select * from (values
    ('replaced', 'select count(*) from public.reminders where client_id = $1 and only_on is not null', 1),
    ('today_due', 'select count(*) from public.push_due_now() p join public.reminders r on r.id = p.reminder_id where r.client_id = $1 and r.only_on is not null', 1)
  ) as x(name, q, want) loop
    execute t.q into n using v_client;
    if n = t.want then v_out := v_out || E'\nok   ' || t.name; else v_fail := v_fail + 1; v_out := v_out || E'\nFAIL ' || t.name || ' ' || n; end if;
  end loop;

  select count(*) into n from public.app_get_reminders(v_code);
  if n = 1 then v_out := v_out || E'\nok   list_hides_one_off'; else v_fail := v_fail + 1; v_out := v_out || E'\nFAIL list ' || n; end if;
  begin perform public.app_move_reminder(v_code, 'אימון', '', v_now, d - 1);
    v_fail := v_fail + 1; v_out := v_out || E'\nFAIL past_day';
  exception when others then v_out := v_out || E'\nok   past_day_refused'; end;
  if has_function_privilege('anon', 'public.push_due_now()', 'execute') then v_fail := v_fail + 1; v_out := v_out || E'\nFAIL push_due_now open to anon';
  else v_out := v_out || E'\nok   push_due_now_closed'; end if;

  raise exception 'RESULT: % FAIL%', v_fail, v_out;
end;
$test$;
