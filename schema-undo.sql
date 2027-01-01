-- מחיקת דיווח שנרשם בטעות, עם ההקלטות של אותו יום.
-- לפי קוד הלקוח, כמו app_save_checkin. אפשר להריץ שוב בלי נזק.
-- ====================================================================
create or replace function public.app_delete_checkin(p_code text, p_day date)
returns void
language plpgsql security definer set search_path = public as $$
declare v_client uuid;
begin
  select id into v_client from public.clients where code = lower(trim(p_code));
  if v_client is null then raise exception 'unknown code'; end if;
  delete from public.checkin_voice where client_id = v_client and day = p_day;
  delete from public.checkins      where client_id = v_client and day = p_day;
end;
$$;
revoke all on function public.app_delete_checkin(text, date) from public;
grant execute on function public.app_delete_checkin(text, date) to anon;
notify pgrst, 'reload schema';
