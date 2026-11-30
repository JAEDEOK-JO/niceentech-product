-- spmt, spmt_admin 역할은 SPMT 전용 계정이라 나이스엔테크 데이터에 접근하지 못하게 한다.
-- 나이스엔테크 계정이 SPMT도 쓰려면 SPMT의 spmt_member 에 등록한다.
begin;

set local lock_timeout = '5s';

create or replace function public.is_active_member()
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
      and p.role::text not in ('spmt', 'spmt_admin')
  )
$$;

-- SPMT 테이블은 spmt_has_access() 가 승인 여부까지 보므로 나이스엔테크 기준 정책을 뺀다.
drop policy if exists spmt_item_active_member_only on public.spmt_item;
drop policy if exists spmt_stock_move_active_member_only on public.spmt_stock_move;

-- 파일 저장소는 나이스엔테크 기준을 따르되, SPMT 버킷만 SPMT 기준을 따른다.
alter policy active_member_only on storage.objects
  using (
    (select public.is_active_member())
    or (bucket_id in ('spmt_item_images', 'spmt_partner_files') and (select public.spmt_has_access()))
  )
  with check (
    (select public.is_active_member())
    or (bucket_id in ('spmt_item_images', 'spmt_partner_files') and (select public.spmt_has_access()))
  );

commit;
