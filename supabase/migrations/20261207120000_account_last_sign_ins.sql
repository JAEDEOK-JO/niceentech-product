-- 뉴 직원목록에 보여 줄 계정별 최근 로그인 시각. super_admin만 볼 수 있다.
create or replace function public.account_last_sign_ins()
returns table (id uuid, last_sign_in_at timestamptz)
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role::text = 'super_admin'
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return query
  select u.id, u.last_sign_in_at
  from auth.users u
  join public.profiles p on p.id = u.id;
end;
$function$;

revoke all on function public.account_last_sign_ins() from public, anon;
grant execute on function public.account_last_sign_ins() to authenticated;
