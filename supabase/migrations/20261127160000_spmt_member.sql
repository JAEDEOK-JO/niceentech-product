-- 나이스엔테크 계정 중 SPMT도 쓰는 사람을 spmt_member 에 둔다.
-- SPMT 접근: 역할이 spmt, spmt_admin, super_admin 이거나 spmt_member 에 있는 승인된 계정.
-- SPMT 관리자: 역할이 spmt_admin, super_admin 이거나 spmt_member.is_admin 인 승인된 계정.
begin;

set local lock_timeout = '5s';

create table if not exists public.spmt_member (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  is_admin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null
);

create or replace function public.spmt_has_access()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.activate is true
      and (
        p.role::text in ('spmt', 'spmt_admin', 'super_admin')
        or exists (select 1 from public.spmt_member m where m.user_id = p.id)
      )
  )
$$;

create or replace function public.spmt_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.activate is true
      and (
        p.role::text in ('spmt_admin', 'super_admin')
        or exists (select 1 from public.spmt_member m where m.user_id = p.id and m.is_admin)
      )
  )
$$;

alter table public.spmt_member enable row level security;
revoke all on public.spmt_member from public, anon;
grant select on public.spmt_member to authenticated;

drop policy if exists spmt_member_select on public.spmt_member;
create policy spmt_member_select
  on public.spmt_member
  for select
  to authenticated
  using ((select public.spmt_has_access()));

grant select on public.spmt_member to chatbot_reader;
drop policy if exists spmt_member_chatbot_select on public.spmt_member;
create policy spmt_member_chatbot_select
  on public.spmt_member
  for select
  to chatbot_reader
  using (true);

-- 관리자용 사람 목록. 검색어가 없으면 SPMT를 쓰는 사람만, 있으면 이름·이메일로 찾는다.
create or replace function public.spmt_list_people(p_query text default '')
returns table (
  id uuid,
  name text,
  email text,
  department text,
  role text,
  access text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  term text := btrim(coalesce(p_query, ''));
begin
  if not public.spmt_is_admin() then
    raise exception 'spmt_admin_required' using errcode = '42501';
  end if;

  return query
  select
    p.id,
    p.name::text,
    p.email::text,
    p.department::text,
    p.role::text,
    case
      when p.role::text in ('spmt_admin', 'super_admin') then 'role_admin'
      when p.role::text = 'spmt' then 'role_user'
      when m.is_admin then 'member_admin'
      when m.user_id is not null then 'member_user'
      else 'none'
    end
  from public.profiles p
  left join public.spmt_member m on m.user_id = p.id
  where p.activate is true
    and (
      (term = '' and (p.role::text in ('spmt', 'spmt_admin', 'super_admin') or m.user_id is not null))
      or (term <> '' and (p.name ilike '%' || term || '%' or p.email ilike '%' || term || '%'))
    )
  order by p.name
  limit 50;
end;
$$;

-- 관리자가 나이스엔테크 계정의 SPMT 사용을 정한다. p_level: none, user, admin.
-- 역할이 spmt, spmt_admin, super_admin 인 계정은 역할로 정해져 있어 여기서 바꾸지 않는다.
create or replace function public.spmt_set_member(p_user_id uuid, p_level text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_role text;
begin
  if not public.spmt_is_admin() then
    raise exception 'spmt_admin_required' using errcode = '42501';
  end if;

  if p_level not in ('none', 'user', 'admin') then
    raise exception 'spmt_invalid_level' using errcode = '22023';
  end if;

  select p.role::text into target_role from public.profiles p where p.id = p_user_id;
  if target_role is null then
    raise exception 'spmt_user_not_found' using errcode = 'P0002';
  end if;
  if target_role in ('spmt', 'spmt_admin', 'super_admin') then
    raise exception 'spmt_role_fixed' using errcode = '22023';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'spmt_self_change' using errcode = '22023';
  end if;

  if p_level = 'none' then
    delete from public.spmt_member where user_id = p_user_id;
  else
    insert into public.spmt_member (user_id, is_admin, created_by)
    values (p_user_id, p_level = 'admin', auth.uid())
    on conflict (user_id) do update
      set is_admin = excluded.is_admin,
          updated_at = now();
  end if;
end;
$$;

-- SPMT 기록에 표시할 사람 이름. SPMT를 쓰는 계정만 부른다.
create or replace function public.spmt_people_names(p_ids uuid[])
returns table (id uuid, name text, email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.spmt_has_access() then
    raise exception 'spmt_access_required' using errcode = '42501';
  end if;

  return query
  select p.id, p.name::text, p.email::text
  from public.profiles p
  where p.id = any (coalesce(p_ids, '{}'::uuid[]));
end;
$$;

revoke all on function public.spmt_list_people(text) from public, anon;
revoke all on function public.spmt_set_member(uuid, text) from public, anon;
revoke all on function public.spmt_people_names(uuid[]) from public, anon;
grant execute on function public.spmt_list_people(text) to authenticated;
grant execute on function public.spmt_set_member(uuid, text) to authenticated;
grant execute on function public.spmt_people_names(uuid[]) to authenticated;

commit;
