-- בדיקת schema-undo.sql. מסתיימת תמיד בשגיאה, שמבטלת הכול. הצלחה: RESULT: 0 FAIL
do $test$
declare a uuid; b uuid; c text := 'zz' || substr(md5(random()::text), 1, 10); n int; f int := 0; o text := '';
begin
  insert into public.clients (code, first_name, start_date) values (c, 'א', current_date) returning id into a;
  insert into public.clients (code, first_name, start_date) values (c || 'b', 'ב', current_date) returning id into b;
  insert into public.checkins (client_id, day, attended) values (a, current_date, 'yes'), (a, current_date - 1, 'yes'), (b, current_date, 'yes');
  insert into public.checkin_voice (client_id, day, slot, mime, b64, secs) values (a, current_date, 'hard', 'audio/mp4', 'AAAA', 1);
  perform public.app_delete_checkin(c, current_date);
  select count(*) into n from public.checkins where client_id = a;
  if n = 1 then o := o || E'\nok   only_that_day'; else f := f + 1; o := o || E'\nFAIL day ' || n; end if;
  select count(*) into n from public.checkin_voice where client_id = a;
  if n = 0 then o := o || E'\nok   voice_gone'; else f := f + 1; o := o || E'\nFAIL voice'; end if;
  select count(*) into n from public.checkins where client_id = b;
  if n = 1 then o := o || E'\nok   other_client_kept'; else f := f + 1; o := o || E'\nFAIL other'; end if;
  begin perform public.app_delete_checkin('no-such-code', current_date); f := f + 1; o := o || E'\nFAIL bad_code';
  exception when others then o := o || E'\nok   bad_code_refused'; end;
  raise exception 'RESULT: % FAIL%', f, o;
end;
$test$;
