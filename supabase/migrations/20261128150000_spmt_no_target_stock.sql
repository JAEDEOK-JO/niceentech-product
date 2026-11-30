-- 목표 재고(미리 만들어 둘 대수)를 쓰지 않는다. 주문 자동 처리는 재고에서 잡고 모자란 대수만 제작한다.
-- 주문 자동 처리. 접수 상태 주문만 한다. 만든 발주서 번호들을 돌려준다.
create or replace function public.spmt_process_sales_order(p_order_id bigint)
returns bigint[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_status text;
  line record;
  free numeric;
  take numeric;
begin
  if not public.spmt_has_access() then
    raise exception 'spmt_access_required' using errcode = '42501';
  end if;

  select o.status into current_status from public.spmt_sales_order o where o.id = p_order_id for update;
  if current_status is null then
    raise exception 'spmt_order_not_found' using errcode = 'P0002';
  end if;
  if current_status <> 'draft' then
    raise exception 'spmt_orders_not_draft' using errcode = '22023';
  end if;

  -- 1. 제품 재고에서 먼저 잡고, 모자란 대수는 이 주문용 제작으로 잡는다.
  for line in
    select l.product_id, l.quantity, i.name
    from public.spmt_sales_order_line l
    join public.spmt_item i on i.id = l.product_id
    where l.order_id = p_order_id
    order by l.product_id
  loop
    perform 1 from public.spmt_item i where i.id = line.product_id for update;
    select i.quantity - coalesce((
      select sum(r.quantity) from public.spmt_stock_reservation r where r.item_id = i.id
    ), 0)
    into free
    from public.spmt_item i where i.id = line.product_id;

    take := least(greatest(free, 0), line.quantity);
    if take > 0 then
      insert into public.spmt_stock_reservation (sales_order_id, item_id, quantity)
      values (p_order_id, line.product_id, take);
    end if;

    if line.quantity - take > 0 then
      if not exists (select 1 from public.spmt_bom b where b.product_id = line.product_id) then
        raise exception 'spmt_product_without_parts:%', line.name using errcode = '22023';
      end if;
      insert into public.spmt_build (product_id, quantity, sales_order_id, created_by)
      values (line.product_id, line.quantity - take, p_order_id, auth.uid());
    end if;
  end loop;

  update public.spmt_sales_order set status = 'ordered', updated_at = now() where id = p_order_id;

  -- 2. 모자란 부품을 발주한다.
  return public.spmt_order_part_shortage(p_order_id);
end;
$$;
