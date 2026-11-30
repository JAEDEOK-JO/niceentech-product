-- 일반 발주 정리.
-- 1) 소모품(테프론, 실리콘 등): 부품처럼 재고·안전재고로 관리하되 제품 구성에는 넣지 않는다. 표시용 구분만 둔다.
-- 2) 공구·비품(파이프렌치 등): 품목으로 등록하지 않고 발주서에 이름만 적는다. 입고해도 재고에 넣지 않는다.
begin;

set local lock_timeout = '5s';

alter table public.spmt_item add column if not exists consumable boolean not null default false;

-- 품목 없이 이름·단위만 적는 발주 줄.
alter table public.spmt_purchase_order_line alter column item_id drop not null;
alter table public.spmt_purchase_order_line add column if not exists item_name text;
alter table public.spmt_purchase_order_line add column if not exists unit text;
alter table public.spmt_purchase_order_line drop constraint if exists spmt_purchase_order_line_item_check;
alter table public.spmt_purchase_order_line
  add constraint spmt_purchase_order_line_item_check
  check (item_id is not null or nullif(btrim(coalesce(item_name, '')), '') is not null);

-- p_lines: [{"item_id": 1, "quantity": 10, "unit_price": 1500}]
--          [{"name": "파이프렌치 18인치", "unit": "개", "quantity": 2, "unit_price": 35000}]  (부가세 포함 단가)
create or replace function public.spmt_create_purchase_order(
  p_partner_id bigint,
  p_due_date date,
  p_memo text,
  p_lines jsonb
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  po bigint;
begin
  if not public.spmt_has_access() then
    raise exception 'spmt_access_required' using errcode = '42501';
  end if;
  if p_partner_id is null or not exists (
    select 1 from public.spmt_partner p where p.id = p_partner_id and p.partner_type in ('purchase', 'both')
  ) then
    raise exception 'spmt_partner_required' using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'spmt_lines_required' using errcode = '22023';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_lines) as x(item_id bigint, name text, quantity numeric, unit_price numeric)
    left join public.spmt_item i on i.id = x.item_id
    where (x.item_id is not null and (i.id is null or i.kind <> 'part'))
      or (x.item_id is null and nullif(btrim(coalesce(x.name, '')), '') is null)
      or x.quantity is null or x.quantity <= 0
      or coalesce(x.unit_price, 0) < 0
  ) then
    raise exception 'spmt_invalid_lines' using errcode = '22023';
  end if;

  insert into public.spmt_purchase_order (po_no, partner_id, due_date, memo, created_by)
  values (
    public.spmt_next_no('PO'), p_partner_id, p_due_date, nullif(btrim(coalesce(p_memo, '')), ''), auth.uid()
  )
  returning id into po;

  insert into public.spmt_purchase_order_line (po_id, item_id, quantity, unit_price)
  select po, x.item_id, sum(x.quantity), max(coalesce(x.unit_price, 0))
  from jsonb_to_recordset(p_lines) as x(item_id bigint, quantity numeric, unit_price numeric)
  where x.item_id is not null
  group by x.item_id;

  insert into public.spmt_purchase_order_line (po_id, item_id, item_name, unit, quantity, unit_price)
  select po, null, btrim(x.name), coalesce(nullif(btrim(coalesce(x.unit, '')), ''), '개'),
         x.quantity, coalesce(x.unit_price, 0)
  from jsonb_to_recordset(p_lines) as x(item_id bigint, name text, unit text, quantity numeric, unit_price numeric)
  where x.item_id is null;

  return po;
end;
$$;

revoke all on function public.spmt_create_purchase_order(bigint, date, text, jsonb) from public, anon;
grant execute on function public.spmt_create_purchase_order(bigint, date, text, jsonb) to authenticated;

-- 발주 입고. 품목이 있는 줄만 재고에 더한다. 다 들어오면 매입 세금계산서를 "수취 대기"로 만든다.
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
    if line.item_id is not null then
      insert into public.spmt_stock_move (item_id, direction, quantity, memo, created_by)
      values (line.item_id, 'in', line.incoming, '발주 입고: ' || po.po_no, auth.uid());
    end if;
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
      select min(coalesce(i.name, pl.item_name))
               || case when count(*) > 1 then ' 외 ' || (count(*) - 1) || '건' else '' end as summary,
             sum(pl.received_quantity * pl.unit_price) as total
      from public.spmt_purchase_order_line pl
      left join public.spmt_item i on i.id = pl.item_id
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

commit;
