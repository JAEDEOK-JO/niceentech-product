-- 품목 단가. 재고 금액은 단가 × 현재고로 계산하고 따로 저장하지 않는다.
begin;

set local lock_timeout = '5s';

alter table public.spmt_item
  add column if not exists unit_price numeric(14, 2) not null default 0;

alter table public.spmt_item
  drop constraint if exists spmt_item_unit_price_check;
alter table public.spmt_item
  add constraint spmt_item_unit_price_check check (unit_price >= 0);

commit;
