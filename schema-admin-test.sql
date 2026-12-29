-- בדיקת schema-admin.sql. להריץ ב-SQL Editor.
--
-- **מסתיים תמיד בשגיאה, ובכוונה:** השגיאה מבטלת את כל מה שנוצר כאן,
-- והתוצאה כתובה בה. הצלחה נראית כך: RESULT: 0 FAIL, ושמונה שורות ok.
-- ====================================================================
do $test$
declare
  v_user   uuid;
  v_coach  uuid;
  v_client uuid;
  v_habit  uuid;
  v_code   text := 'zz' || substr(md5(random()::text), 1, 10);
  v_claims text;
  v_out    text := '';
  v_fail   int  := 0;
  v_got    text;
  v_n      int;
  t        record;
begin
  select u.id into v_user from auth.users u
   where not exists (select 1 from public.coaches c where c.user_id = u.id) limit 1;
  if v_user is null then raise exception 'RESULT: אין משתמש שאינו מלווה לבדוק איתו'; end if;

  insert into public.coaches (key, name, user_id, is_admin)
  values (md5(random()::text), 'מלווה בדיקה', v_user, false) returning id into v_coach;
  insert into public.clients (code, first_name, start_date, coach_id)
  values (v_code, 'לקוח בדיקה', current_date, v_coach) returning id into v_client;
  insert into public.habits (client_id, name) values (v_client, 'הרגל בדיקה') returning id into v_habit;
  insert into public.habit_days (habit_id, day) values (v_habit, current_date);
  -- user_id מלא, אחרת איפוס שלו אינו שינוי ואין מה לבדוק
  update public.clients set user_id = null where user_id = v_user;
  update public.clients set user_id = v_user where id = v_client;

  v_claims := json_build_object('sub', v_user, 'role', 'authenticated')::text;

  for t in select * from (values
    ('coach_open_tasks',   false, true,  'update public.clients set open_tasks = ''{loop}'' where id = $1', 'ok'),
    ('coach_habit_name',   false, true,  'update public.clients set habit_name = ''x'' where id = $1',      '42501'),
    ('coach_user_id',      false, true,  'update public.clients set user_id = null where id = $1', '42501'),
    ('coach_other_client', false, true,  'update public.clients set open_tasks = ''{loop}'' where id <> $1', 'rows=0'),
    ('coach_reads_habits', false, true,  'select h.id from public.habits h join public.habit_days d on d.habit_id = h.id where h.client_id = $1', 'ok'),
    ('admin_habit_name',   true,  true,  'update public.clients set habit_name = ''קריאה'' where id = $1',  'ok'),
    ('server_update',      false, false, 'update public.clients set habit_name = ''כתיבה'' where id = $1',  'ok')
  ) as x(name, is_admin, logged_in, q, want)
  loop
    update public.coaches set is_admin = t.is_admin where id = v_coach;
    begin
      if t.logged_in then
        perform set_config('request.jwt.claims', v_claims, true);
        perform set_config('role', 'authenticated', true);
      end if;
      execute t.q using v_client;
      get diagnostics v_n = row_count;
      v_got := case when v_n = 1 then 'ok' else 'rows=' || v_n end;
    exception when others then
      v_got := sqlstate;
      if v_got <> t.want then v_got := v_got || ' ' || sqlerrm; end if;
    end;
    perform set_config('role', 'postgres', true);
    perform set_config('request.jwt.claims', '', true);
    if v_got = t.want then v_out := v_out || E'\nok   ' || t.name;
    else v_fail := v_fail + 1; v_out := v_out || E'\nFAIL ' || t.name || ': ' || v_got; end if;
  end loop;

  begin
    execute 'select habit_name from public.app_get_client($1)' into v_got using v_code;
  exception when others then v_got := sqlerrm; end;
  if v_got = 'כתיבה' then v_out := v_out || E'\nok   get_client_habit';
  else v_fail := v_fail + 1; v_out := v_out || E'\nFAIL get_client_habit: ' || coalesce(v_got, 'null'); end if;

  raise exception 'RESULT: % FAIL%', v_fail, v_out;
end;
$test$;
