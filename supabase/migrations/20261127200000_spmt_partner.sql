-- SPMT 거래처와 사업자등록증 파일 저장소.
-- SPMT를 쓰는 계정이 등록·수정하고, 삭제는 관리자가 삭제 비밀번호로만 한다.
begin;

set local lock_timeout = '5s';

create table if not exists public.spmt_partner (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null,
  active boolean not null default true,
  partner_type text not null default 'both',
  name text not null,
  business_number text,
  corporate_number text,
  representative text,
  business_type text,
  business_item text,
  opened_on date,
  postal_code text,
  address text,
  address_detail text,
  phone text,
  fax text,
  email text,
  tax_email text,
  website text,
  manager_name text,
  manager_position text,
  manager_phone text,
  manager_email text,
  payment_terms text,
  bank_name text,
  bank_account text,
  bank_holder text,
  memo text,
  license_path text,
  constraint spmt_partner_type_check check (partner_type in ('sales', 'purchase', 'both')),
  constraint spmt_partner_name_check check (btrim(name) <> ''),
  constraint spmt_partner_business_number_check
    check (business_number is null or business_number ~ '^[0-9]{10}$')
);

create index if not exists spmt_partner_active_name_idx
  on public.spmt_partner (active, name);

create unique index if not exists spmt_partner_business_number_idx
  on public.spmt_partner (business_number)
  where business_number is not null;

alter table public.spmt_partner enable row level security;
revoke all on public.spmt_partner from public, anon, authenticated;
grant select, insert, update on public.spmt_partner to authenticated;
grant usage, select on sequence public.spmt_partner_id_seq to authenticated;

drop policy if exists spmt_partner_select on public.spmt_partner;
create policy spmt_partner_select
  on public.spmt_partner for select to authenticated
  using ((select public.spmt_has_access()));

drop policy if exists spmt_partner_insert on public.spmt_partner;
create policy spmt_partner_insert
  on public.spmt_partner for insert to authenticated
  with check ((select public.spmt_has_access()));

drop policy if exists spmt_partner_update on public.spmt_partner;
create policy spmt_partner_update
  on public.spmt_partner for update to authenticated
  using ((select public.spmt_has_access()))
  with check ((select public.spmt_has_access()));

-- 챗봇은 계좌 정보와 첨부 파일 경로를 읽지 못한다.
revoke all on public.spmt_partner from chatbot_reader;
grant select (
  id, created_at, updated_at, active, partner_type, name, business_number, corporate_number,
  representative, business_type, business_item, opened_on, postal_code, address, address_detail,
  phone, fax, email, tax_email, website, manager_name, manager_position, manager_phone,
  manager_email, payment_terms, memo
) on public.spmt_partner to chatbot_reader;

drop policy if exists spmt_partner_chatbot_select on public.spmt_partner;
create policy spmt_partner_chatbot_select
  on public.spmt_partner for select to chatbot_reader
  using (true);

-- 관리자가 삭제 비밀번호를 맞게 넣으면 거래처를 지우고, 첨부 파일 경로를 돌려준다.
create or replace function public.spmt_delete_partner(p_partner_id bigint, p_password text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  stored text;
  removed_file text;
begin
  if not public.spmt_is_admin() then
    raise exception 'spmt_admin_required' using errcode = '42501';
  end if;

  select s.delete_password_hash into stored from public.spmt_setting s where s.id = 1;
  if stored is null or stored <> extensions.crypt(coalesce(p_password, ''), stored) then
    raise exception 'spmt_wrong_password' using errcode = '28P01';
  end if;

  delete from public.spmt_partner p
  where p.id = p_partner_id
  returning p.license_path into removed_file;

  if not found then
    raise exception 'spmt_partner_not_found' using errcode = 'P0002';
  end if;

  return removed_file;
end;
$$;

revoke all on function public.spmt_delete_partner(bigint, text) from public, anon;
grant execute on function public.spmt_delete_partner(bigint, text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'spmt_partner_files',
  'spmt_partner_files',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists spmt_partner_files_select on storage.objects;
create policy spmt_partner_files_select
  on storage.objects for select to authenticated
  using (bucket_id = 'spmt_partner_files' and (select public.spmt_has_access()));

drop policy if exists spmt_partner_files_insert on storage.objects;
create policy spmt_partner_files_insert
  on storage.objects for insert to authenticated
  with check (bucket_id = 'spmt_partner_files' and (select public.spmt_has_access()));

drop policy if exists spmt_partner_files_delete on storage.objects;
create policy spmt_partner_files_delete
  on storage.objects for delete to authenticated
  using (bucket_id = 'spmt_partner_files' and (select public.spmt_has_access()));

-- 다른 저장소 정책이 있어도 SPMT 계정이 아니면 이 저장소에 접근하지 못한다.
drop policy if exists spmt_partner_files_spmt_access_only on storage.objects;
create policy spmt_partner_files_spmt_access_only
  on storage.objects as restrictive for all to authenticated
  using (bucket_id <> 'spmt_partner_files' or (select public.spmt_has_access()))
  with check (bucket_id <> 'spmt_partner_files' or (select public.spmt_has_access()));

commit;
