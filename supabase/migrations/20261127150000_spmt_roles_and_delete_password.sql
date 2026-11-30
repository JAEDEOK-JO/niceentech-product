-- SPMT 역할(spmt, spmt_admin)과 SPMT 접근 제한, 삭제 비밀번호를 만든다.
-- profile_role 은 나이스엔테크와 같이 쓰는 공용 타입이라 값만 추가한다.
alter type public.profile_role add value if not exists 'spmt';
alter type public.profile_role add value if not exists 'spmt_admin';

set local lock_timeout = '5s';

-- 승인된 계정의 역할이 spmt, spmt_admin, super_admin 이면 SPMT를 쓸 수 있다.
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
      and p.role::text in ('spmt', 'spmt_admin', 'super_admin')
  )
$$;

-- SPMT 관리자는 spmt_admin 과 super_admin 이다.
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
      and p.role::text in ('spmt_admin', 'super_admin')
  )
$$;

revoke all on function public.spmt_has_access() from public, anon;
revoke all on function public.spmt_is_admin() from public, anon;
grant execute on function public.spmt_has_access() to authenticated;
grant execute on function public.spmt_is_admin() to authenticated;

-- SPMT 역할이 아닌 나이스엔테크 계정은 SPMT 자료에 접근하지 못한다.
drop policy if exists spmt_item_spmt_access_only on public.spmt_item;
create policy spmt_item_spmt_access_only
  on public.spmt_item
  as restrictive
  for all
  to authenticated
  using ((select public.spmt_has_access()))
  with check ((select public.spmt_has_access()));

drop policy if exists spmt_stock_move_spmt_access_only on public.spmt_stock_move;
create policy spmt_stock_move_spmt_access_only
  on public.spmt_stock_move
  as restrictive
  for all
  to authenticated
  using ((select public.spmt_has_access()))
  with check ((select public.spmt_has_access()));

drop policy if exists spmt_item_images_spmt_access_only on storage.objects;
create policy spmt_item_images_spmt_access_only
  on storage.objects
  as restrictive
  for all
  to authenticated
  using (bucket_id <> 'spmt_item_images' or (select public.spmt_has_access()))
  with check (bucket_id <> 'spmt_item_images' or (select public.spmt_has_access()));

-- 품목 삭제는 spmt_delete_item 함수로만 한다. 직접 삭제 정책은 없앤다.
drop policy if exists spmt_item_delete on public.spmt_item;

-- 삭제 비밀번호. 해시만 저장하고, 화면과 챗봇은 이 표를 읽지 못한다.
create table if not exists public.spmt_setting (
  id smallint primary key default 1,
  delete_password_hash text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  constraint spmt_setting_single_row check (id = 1)
);

alter table public.spmt_setting enable row level security;
revoke all on public.spmt_setting from public, anon, authenticated, chatbot_reader;

insert into public.spmt_setting (id, delete_password_hash)
-- 초기 비밀번호는 저장소가 공개라 적지 않는다. 적용할 때 직접 넣는다.
values (1, extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')))
on conflict (id) do nothing;

-- 관리자가 비밀번호를 맞게 넣으면 품목을 지우고, 지운 품목의 이미지 경로를 돌려준다.
create or replace function public.spmt_delete_item(p_item_id bigint, p_password text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  stored text;
  removed_image text;
begin
  if not public.spmt_is_admin() then
    raise exception 'spmt_admin_required' using errcode = '42501';
  end if;

  select s.delete_password_hash into stored from public.spmt_setting s where s.id = 1;
  if stored is null or stored <> extensions.crypt(coalesce(p_password, ''), stored) then
    raise exception 'spmt_wrong_password' using errcode = '28P01';
  end if;

  delete from public.spmt_item i
  where i.id = p_item_id
  returning i.image_path into removed_image;

  if not found then
    raise exception 'spmt_item_not_found' using errcode = 'P0002';
  end if;

  return removed_image;
end;
$$;

-- 관리자가 지금 비밀번호를 맞게 넣으면 새 비밀번호로 바꾼다.
create or replace function public.spmt_change_delete_password(p_current text, p_next text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  stored text;
begin
  if not public.spmt_is_admin() then
    raise exception 'spmt_admin_required' using errcode = '42501';
  end if;

  if char_length(coalesce(p_next, '')) < 4 then
    raise exception 'spmt_password_too_short' using errcode = '22023';
  end if;

  select s.delete_password_hash into stored from public.spmt_setting s where s.id = 1 for update;
  if stored is null or stored <> extensions.crypt(coalesce(p_current, ''), stored) then
    raise exception 'spmt_wrong_password' using errcode = '28P01';
  end if;

  update public.spmt_setting
  set delete_password_hash = extensions.crypt(p_next, extensions.gen_salt('bf')),
      updated_at = now(),
      updated_by = auth.uid()
  where id = 1;
end;
$$;

revoke all on function public.spmt_delete_item(bigint, text) from public, anon;
revoke all on function public.spmt_change_delete_password(text, text) from public, anon;
grant execute on function public.spmt_delete_item(bigint, text) to authenticated;
grant execute on function public.spmt_change_delete_password(text, text) to authenticated;
