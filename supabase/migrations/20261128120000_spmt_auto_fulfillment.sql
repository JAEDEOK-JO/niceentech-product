-- 주문 자동 처리와 제품 재고.
-- 주문을 넣으면: 제품 재고에서 먼저 잡고 → 모자란 대수는 제작으로 잡고 → 목표 재고(safety_quantity)보다
-- 적으면 재고용 제작도 잡고 → 제작에 필요한 부품 중 모자란 것만 매입처별로 발주서를 만든다.
-- 부품 모자람 = 제작 대기 중인 부품 수요 + 예전 방식 부품 예약 - 현재고 - 입고 예정(열린 발주)
begin;

set local lock_timeout = '5s';

-- 제작: 부품으로 제품을 만드는 일. sales_order_id 가 있으면 그 주문용, 없으면 재고용이다.
create table if not exists public.spmt_build (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null,
  product_id bigint not null references public.spmt_item (id) on delete restrict,
  quantity numeric(14, 2) not null,
  sales_order_id bigint references public.spmt_sales_order (id) on delete set null,
  status text not null default 'planned',
  done_at timestamptz,
  memo text,
  constraint spmt_build_quantity_check check (quantity > 0),
  constraint spmt_build_status_check check (status in ('planned', 'done', 'canceled'))
);
create index if not exists spmt_build_status_idx on public.spmt_build (status, created_at desc);
create index if not exists spmt_build_order_idx on public.spmt_build (sales_order_id);
create index if not exists spmt_build_product_idx on public.spmt_build (product_id);

alter table public.spmt_build enable row level security;
revoke all on public.spmt_build from public, anon, authenticated;
grant select on public.spmt_build to authenticated;
drop policy if exists spmt_build_select on public.spmt_build;
create policy spmt_build_select on public.spmt_build for select to authenticated
  using ((select public.spmt_has_access()));
grant select on public.spmt_build to chatbot_reader;
drop policy if exists spmt_build_chatbot_select on public.spmt_build;
create policy spmt_build_chatbot_select on public.spmt_build for select to chatbot_reader using (true);

-- 지금 모자란 부품과 그 매입처. 발주를 만들 때마다 다시 계산한다.
create or replace function public.spmt_part_shortage()
returns table (item_id bigint, supplier_id bigint, shortage numeric)
language sql
stable
security definer
set search_path = ''
as $$
  with demand as (
    select b.part_id as item_id, bu.quantity * b.quantity as qty
    from public.spmt_build bu
    join public.spmt_bom b on b.product_id = bu.product_id
    where bu.status = 'planned'
    union all
    select r.item_id, r.quantity
    from public.spmt_stock_reservation r
    join public.spmt_item i on i.id = r.item_id
    where i.kind = 'part'
  ),
  need as (
    select d.item_id, sum(d.qty) as qty from demand d group by d.item_id
  ),
  coming as (
    select pl.item_id, sum(pl.quantity - pl.received_quantity) as qty
    from public.spmt_purchase_order_line pl
    join public.spmt_purchase_order po on po.id = pl.po_id
    where po.status in ('draft', 'sent', 'partial')
    group by pl.item_id
  )
  select i.id, i.supplier_id, need.qty - i.quantity - coalesce(coming.qty, 0)
  from need
  join public.spmt_item i on i.id = need.item_id
  left join coming on coming.item_id = i.id
  where need.qty - i.quantity - coalesce(coming.qty, 0) > 0
$$;

-- 모자란 부품을 매입처별 발주서로 만든다. 만든 발주서 번호들을 돌려준다.
create or replace function public.spmt_order_part_shortage(p_sales_order_id bigint)
returns bigint[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  missing text;
  suppliers bigint[];
  v_supplier bigint;
  po bigint;
  created bigint[] := '{}';
begin
  select string_agg(distinct i.name, ', ') into missing
  from public.spmt_part_shortage() s
  join public.spmt_item i on i.id = s.item_id
  where s.supplier_id is null;
  if missing is not null then
    raise exception 'spmt_part_without_supplier:%', missing using errcode = '22023';
  end if;

  select array_agg(distinct s.supplier_id order by s.supplier_id) into suppliers
  from public.spmt_part_shortage() s;

  foreach v_supplier in array coalesce(suppliers, '{}') loop
    insert into public.spmt_purchase_order (po_no, partner_id, created_by)
    values (public.spmt_next_no('PO'), v_supplier, auth.uid())
    returning id into po;

    insert into public.spmt_purchase_order_line (po_id, item_id, quantity, unit_price)
    select po, s.item_id, s.shortage, i.unit_price
    from public.spmt_part_shortage() s
    join public.spmt_item i on i.id = s.item_id
    where s.supplier_id = v_supplier;

    if p_sales_order_id is not null then
      insert into public.spmt_purchase_order_source (purchase_order_id, sales_order_id)
      values (po, p_sales_order_id);
    end if;

    created := created || po;
  end loop;

  return created;
end;
$$;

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
  prod record;
  free numeric;
  take numeric;
  projected numeric;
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

  -- 2. 목표 재고가 있는 제품은 남는 재고가 목표보다 적으면 재고용 제작을 더 잡는다.
  for prod in
    select distinct i.id, i.name, i.quantity, i.safety_quantity
    from public.spmt_sales_order_line l
    join public.spmt_item i on i.id = l.product_id
    where l.order_id = p_order_id and i.safety_quantity > 0
  loop
    projected := prod.quantity
      - coalesce((select sum(r.quantity) from public.spmt_stock_reservation r where r.item_id = prod.id), 0)
      + coalesce((
          select sum(bu.quantity) from public.spmt_build bu
          where bu.product_id = prod.id and bu.sales_order_id is null and bu.status = 'planned'
        ), 0);
    if projected < prod.safety_quantity then
      if not exists (select 1 from public.spmt_bom b where b.product_id = prod.id) then
        raise exception 'spmt_product_without_parts:%', prod.name using errcode = '22023';
      end if;
      insert into public.spmt_build (product_id, quantity, memo, created_by)
      values (prod.id, prod.safety_quantity - projected, '목표 재고 보충', auth.uid());
    end if;
  end loop;

  update public.spmt_sales_order set status = 'ordered', updated_at = now() where id = p_order_id;

  -- 3. 모자란 부품을 발주한다.
  return public.spmt_order_part_shortage(p_order_id);
end;
$$;

-- 재고용 제작을 잡고, 모자란 부품을 발주한다.
create or replace function public.spmt_plan_build(p_product_id bigint, p_quantity numeric)
returns bigint[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  product_name text;
begin
  if not public.spmt_has_access() then
    raise exception 'spmt_access_required' using errcode = '42501';
  end if;
  if p_quantity is null or p_quantity <= 0 or p_quantity <> trunc(p_quantity) then
    raise exception 'spmt_invalid_quantity' using errcode = '22023';
  end if;
  select i.name into product_name
  from public.spmt_item i where i.id = p_product_id and i.kind = 'product' and i.active;
  if product_name is null then
    raise exception 'spmt_item_not_found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.spmt_bom b where b.product_id = p_product_id) then
    raise exception 'spmt_product_without_parts:%', product_name using errcode = '22023';
  end if;

  insert into public.spmt_build (product_id, quantity, created_by)
  values (p_product_id, p_quantity, auth.uid());

  return public.spmt_order_part_shortage(null);
end;
$$;

-- 제작 완료: 부품을 재고에서 빼고 제품 재고를 늘린다. 주문용 제작이면 만든 제품을 그 주문에 잡는다.
create or replace function public.spmt_finish_build(p_build_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  bu record;
  product_name text;
begin
  select * into bu from public.spmt_build where id = p_build_id for update;
  if not found then
    raise exception 'spmt_build_not_found' using errcode = 'P0002';
  end if;
  if bu.status <> 'planned' then
    raise exception 'spmt_build_closed' using errcode = '22023';
  end if;
  select i.name into product_name from public.spmt_item i where i.id = bu.product_id;

  insert into public.spmt_stock_move (item_id, direction, quantity, memo, created_by)
  select b.part_id, 'out', bu.quantity * b.quantity,
         '제작: ' || product_name || ' ' || trim_scale(bu.quantity)::text || '대',
         auth.uid()
  from public.spmt_bom b
  where b.product_id = bu.product_id
  order by b.part_id;

  insert into public.spmt_stock_move (item_id, direction, quantity, memo, created_by)
  values (bu.product_id, 'in', bu.quantity, '제작 완료', auth.uid());

  if bu.sales_order_id is not null then
    insert into public.spmt_stock_reservation (sales_order_id, item_id, quantity)
    values (bu.sales_order_id, bu.product_id, bu.quantity)
    on conflict (sales_order_id, item_id)
    do update set quantity = public.spmt_stock_reservation.quantity + excluded.quantity;
  end if;

  update public.spmt_build set status = 'done', done_at = now() where id = p_build_id;
end;
$$;

create or replace function public.spmt_complete_build(p_build_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.spmt_has_access() then
    raise exception 'spmt_access_required' using errcode = '42501';
  end if;
  perform public.spmt_finish_build(p_build_id);
end;
$$;

-- 재고용 제작만 취소한다. 주문용 제작은 주문을 취소하면 함께 취소된다.
create or replace function public.spmt_cancel_build(p_build_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.spmt_has_access() then
    raise exception 'spmt_access_required' using errcode = '42501';
  end if;
  update public.spmt_build
  set status = 'canceled'
  where id = p_build_id and status = 'planned' and sales_order_id is null;
  if not found then
    raise exception 'spmt_build_closed' using errcode = '22023';
  end if;
end;
$$;

-- 출고: 아직 안 끝난 이 주문용 제작을 마치고, 잡아 둔 제품(예전 주문은 부품)을 재고에서 뺀다.
create or replace function public.spmt_ship_sales_order(p_order_id bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  so record;
  bu record;
  held record;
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

  for bu in
    select b.id from public.spmt_build b
    where b.sales_order_id = p_order_id and b.status = 'planned'
    order by b.id
  loop
    perform public.spmt_finish_build(bu.id);
  end loop;

  for held in
    select r.item_id, r.quantity from public.spmt_stock_reservation r where r.sales_order_id = p_order_id
  loop
    insert into public.spmt_stock_move (item_id, direction, quantity, memo, created_by)
    values (held.item_id, 'out', held.quantity, '주문 출고: ' || so.order_no, auth.uid());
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

-- 주문 취소. 잡아 둔 재고를 풀고, 아직 안 한 이 주문용 제작을 취소한다. 이미 만든 발주는 따로 취소한다.
create or replace function public.spmt_cancel_sales_order(p_order_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_status text;
begin
  if not public.spmt_has_access() then
    raise exception 'spmt_access_required' using errcode = '42501';
  end if;
  select status into current_status from public.spmt_sales_order where id = p_order_id for update;
  if current_status is null then
    raise exception 'spmt_order_not_found' using errcode = 'P0002';
  end if;
  if current_status not in ('draft', 'ordered') then
    raise exception 'spmt_order_locked' using errcode = '22023';
  end if;
  delete from public.spmt_stock_reservation where sales_order_id = p_order_id;
  update public.spmt_build set status = 'canceled'
  where sales_order_id = p_order_id and status = 'planned';
  update public.spmt_sales_order set status = 'canceled', updated_at = now() where id = p_order_id;
end;
$$;

-- 안에서만 쓰는 함수는 화면에서 직접 부르지 못하게 한다.
revoke all on function public.spmt_part_shortage() from public, anon, authenticated;
revoke all on function public.spmt_order_part_shortage(bigint) from public, anon, authenticated;
revoke all on function public.spmt_finish_build(bigint) from public, anon, authenticated;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.spmt_process_sales_order(bigint)',
    'public.spmt_plan_build(bigint, numeric)',
    'public.spmt_complete_build(bigint)',
    'public.spmt_cancel_build(bigint)',
    'public.spmt_ship_sales_order(bigint)',
    'public.spmt_cancel_sales_order(bigint)'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;

commit;
