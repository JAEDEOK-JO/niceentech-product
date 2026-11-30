-- 단가는 부가세 포함 가격이다. 합계(수량 × 단가)를 1.1로 나눠 공급가액을 잡고, 나머지를 부가세로 둔다.
-- 예: 합계 1,000,000원 → 공급가액 909,091원 + 부가세 90,909원.
-- 앱 계산은 src/lib/vat.ts 의 splitVat 와 같다.

create or replace function public.spmt_split_vat(p_total numeric)
returns table (supply numeric, tax numeric)
language sql
immutable
set search_path = ''
as $$
  select round(round(p_total) / 1.1), round(p_total) - round(round(p_total) / 1.1)
$$;

-- 발주 입고. 들어온 수량만큼 재고에 더하고, 다 들어오면 매입 세금계산서를 "수취 대기"로 만든다.
-- p_lines: [{"line_id": 1, "quantity": 2}]
create or replace function public.spmt_receive_purchase(p_po_id bigint, p_lines jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  po record;
  line record;
  done integer := 0;
  next_status text;
begin
  if not public.spmt_has_access() then
    raise exception 'spmt_access_required' using errcode = '42501';
  end if;

  select * into po from public.spmt_purchase_order where id = p_po_id for update;
  if not found then
    raise exception 'spmt_po_not_found' using errcode = 'P0002';
  end if;
  if po.status in ('received', 'canceled') then
    raise exception 'spmt_po_closed' using errcode = '22023';
  end if;

  for line in
    select pl.id, pl.item_id, pl.quantity, pl.received_quantity, x.quantity as incoming
    from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as x(line_id bigint, quantity numeric)
    join public.spmt_purchase_order_line pl on pl.id = x.line_id and pl.po_id = p_po_id
    where x.quantity > 0
    for update of pl
  loop
    if line.received_quantity + line.incoming > line.quantity then
      raise exception 'spmt_receive_over' using errcode = '22023';
    end if;
    insert into public.spmt_stock_move (item_id, direction, quantity, memo, created_by)
    values (line.item_id, 'in', line.incoming, '발주 입고: ' || po.po_no, auth.uid());
    update public.spmt_purchase_order_line
    set received_quantity = received_quantity + line.incoming
    where id = line.id;
    done := done + 1;
  end loop;

  if done = 0 then
    raise exception 'spmt_receive_empty' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.spmt_purchase_order_line pl
    where pl.po_id = p_po_id and pl.received_quantity < pl.quantity
  ) then
    next_status := 'partial';
  else
    next_status := 'received';
    insert into public.spmt_tax_invoice (
      direction, partner_id, purchase_order_id, item_summary, supply_amount, tax_amount, status, created_by
    )
    select 'purchase', po.partner_id, po.id, t.summary, v.supply, v.tax, 'waiting', auth.uid()
    from (
      select min(i.name) || case when count(*) > 1 then ' 외 ' || (count(*) - 1) || '건' else '' end as summary,
             sum(pl.received_quantity * pl.unit_price) as total
      from public.spmt_purchase_order_line pl
      join public.spmt_item i on i.id = pl.item_id
      where pl.po_id = p_po_id
    ) t
    cross join lateral public.spmt_split_vat(t.total) v;
  end if;

  update public.spmt_purchase_order
  set status = next_status, updated_at = now()
  where id = p_po_id;

  return next_status;
end;
$$;

-- 출고. 주문에 예약한 부품을 재고에서 빼고, 매출 세금계산서를 "작성"으로 만든다.
create or replace function public.spmt_ship_sales_order(p_order_id bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  so record;
  part record;
  invoice bigint;
begin
  if not public.spmt_has_access() then
    raise exception 'spmt_access_required' using errcode = '42501';
  end if;

  select * into so from public.spmt_sales_order where id = p_order_id for update;
  if not found then
    raise exception 'spmt_order_not_found' using errcode = 'P0002';
  end if;
  if so.status <> 'ordered' then
    raise exception 'spmt_order_not_ready' using errcode = '22023';
  end if;

  for part in
    select r.item_id, r.quantity from public.spmt_stock_reservation r where r.sales_order_id = p_order_id
  loop
    insert into public.spmt_stock_move (item_id, direction, quantity, memo, created_by)
    values (part.item_id, 'out', part.quantity, '주문 출고: ' || so.order_no, auth.uid());
  end loop;

  delete from public.spmt_stock_reservation where sales_order_id = p_order_id;

  update public.spmt_sales_order
  set status = 'shipped', shipped_at = now(), updated_at = now()
  where id = p_order_id;

  insert into public.spmt_tax_invoice (
    direction, partner_id, sales_order_id, item_summary, supply_amount, tax_amount, status, created_by
  )
  select 'sales', so.partner_id, so.id, t.summary, v.supply, v.tax, 'draft', auth.uid()
  from (
    select min(i.name) || case when count(*) > 1 then ' 외 ' || (count(*) - 1) || '건' else '' end as summary,
           sum(l.quantity * l.unit_price) as total
    from public.spmt_sales_order_line l
    join public.spmt_item i on i.id = l.product_id
    where l.order_id = p_order_id
  ) t
  cross join lateral public.spmt_split_vat(t.total) v
  returning id into invoice;

  return invoice;
end;
$$;
