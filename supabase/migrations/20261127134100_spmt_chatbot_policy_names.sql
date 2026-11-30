-- spmt_ 테이블의 정책 이름에 spmt_ 접두사를 붙입니다. 권한은 그대로입니다.
begin;

set local lock_timeout = '5s';

-- active_member_only 는 niceentech-product 20261125081000 마이그레이션이 만든 정책입니다.
do $$
declare
  target text;
begin
  foreach target in array array['spmt_item', 'spmt_stock_move'] loop
    if exists (
      select 1
      from pg_policies
      where schemaname = 'public'
        and tablename = target
        and policyname = 'active_member_only'
    ) then
      execute format(
        'alter policy active_member_only on public.%I rename to %I',
        target,
        target || '_active_member_only'
      );
    end if;
  end loop;
end;
$$;

drop policy if exists spmt_item_chatbot_select on public.spmt_item;
create policy spmt_item_chatbot_select
  on public.spmt_item
  for select
  to chatbot_reader
  using (true);

drop policy if exists chatbot_reader_read on public.spmt_item;

drop policy if exists spmt_stock_move_chatbot_select on public.spmt_stock_move;
create policy spmt_stock_move_chatbot_select
  on public.spmt_stock_move
  for select
  to chatbot_reader
  using (true);

drop policy if exists chatbot_reader_read on public.spmt_stock_move;

commit;
