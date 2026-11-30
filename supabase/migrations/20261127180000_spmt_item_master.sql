-- 품목 목록과 재고를 나눈다.
-- 품목은 지우지 않고 사용 중지(active = false)로 숨긴다. 입출고 기록이 있는 품목은 지울 수 없다.
-- 입출고 기록은 추가만 할 수 있고, 고치거나 지우지 못한다. 3개월 지난 기록 정리는 함수로만 한다.
begin;

set local lock_timeout = '5s';

alter table public.spmt_item
  add column if not exists active boolean not null default true;

create index if not exists spmt_item_active_name_idx
  on public.spmt_item (active, name);

-- 품목을 지우면 입출고 기록이 같이 지워지던 것을 막는다.
alter table public.spmt_stock_move
  drop constraint if exists spmt_stock_move_item_id_fkey;
alter table public.spmt_stock_move
  add constraint spmt_stock_move_item_id_fkey
  foreign key (item_id) references public.spmt_item (id) on delete restrict;

-- 입출고 기록은 화면이나 API로 고치거나 지우지 못한다.
drop policy if exists spmt_stock_move_update on public.spmt_stock_move;
drop policy if exists spmt_stock_move_delete on public.spmt_stock_move;
revoke update, delete on public.spmt_stock_move from authenticated;

-- 3개월 지난 입출고 기록을 지운다. SPMT를 쓰는 계정이면 부를 수 있다.
create or replace function public.spmt_purge_old_moves()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  if not public.spmt_has_access() then
    return 0;
  end if;

  delete from public.spmt_stock_move m
  where m.created_at < now() - interval '3 months';
  get diagnostics removed = row_count;
  return removed;
end;
$$;

-- 관리자가 비밀번호를 맞게 넣으면 품목을 지운다. 입출고 기록이 있으면 지우지 않는다.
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

  if exists (select 1 from public.spmt_stock_move m where m.item_id = p_item_id) then
    raise exception 'spmt_item_has_moves' using errcode = '23503';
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

revoke all on function public.spmt_purge_old_moves() from public, anon;
grant execute on function public.spmt_purge_old_moves() to authenticated;

commit;
