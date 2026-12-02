-- 외주 기능 삭제. 지우기 전에 backup 스키마에 사본을 남긴다.
-- product_list, product_list_test의 외주 컬럼은 20261202130100 파일에서 따로 지운다.
begin;

create schema if not exists backup;
revoke all on schema backup from public, anon, authenticated;

create table backup.outsourcing_company_20261202 as table public.outsourcing_company;
create table backup.outsourcing_management_20261202 as table public.outsourcing_management;
create table backup.product_list_outsourcing_20261202 as
  select id, outsourcing, outsourcing_company_id
  from public.product_list
  where outsourcing is true or outsourcing_company_id is not null;
create table backup.profiles_vendor_20261202 as
  select p.id, p.name, p.role::text as role, p.is_vendor, p.activate, u.email, u.created_at as user_created_at
  from public.profiles p
  left join auth.users u on u.id = p.id
  where p.is_vendor is true or p.role::text = '외주';

-- 실시간 발행에서 먼저 뺀다
do $$
begin
  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'outsourcing_management'
  ) then
    alter publication supabase_realtime drop table public.outsourcing_management;
  end if;
end $$;

-- 외주 업체를 가리키는 외래키만 먼저 끊는다 (컬럼 값은 그대로 둔다)
alter table public.product_list drop constraint if exists product_list_outsourcing_company_id_fkey;
alter table public.product_list_test drop constraint if exists product_list_test_outsourcing_company_id_fkey;

-- 외주 테이블 (정책도 함께 지워진다)
drop table public.outsourcing_management;
drop table public.outsourcing_company;

-- 외주 업체 가입 계정 (에이치에스테크). profiles 행은 함께 지워진다
delete from auth.users where id = '1e118939-ce74-465e-918e-5d69c4536baa';

-- 협력사 표시 컬럼
alter table public.profiles drop column is_vendor;

commit;
