-- SPMT 주문 흐름: 제품 구성(부품) → 주문(수주) → 부품 계산 → 발주 → 입고 → 출고 → 세금계산서.
-- 수량을 바꾸는 단계는 모두 DB 함수로 처리해 중간에 끊겨도 어긋나지 않게 한다.
begin;

set local lock_timeout = '5s';

-- 품목 구분: 부품(part)은 재고로 관리하고, 제품(product)은 부품으로 만든다.
alter table public.spmt_item
  add column if not exists kind text not null default 'part';
alter table public.spmt_item
  drop constraint if exists spmt_item_kind_check;
alter table public.spmt_item
  add constraint spmt_item_kind_check check (kind in ('part', 'product'));

-- 부품의 기본 매입처. 발주서는 이 매입처별로 묶인다.
alter table public.spmt_item
  add column if not exists supplier_id bigint references public.spmt_partner (id) on delete set null;

create index if not exists spmt_item_kind_idx on public.spmt_item (kind, active, name);
create index if not exists spmt_item_supplier_idx on public.spmt_item (supplier_id);

-- 제품 구성: 제품 1개에 들어가는 부품과 수량.
create table if not exists public.spmt_bom (
  product_id bigint not null references public.spmt_item (id) on delete cascade,
  part_id bigint not null references public.spmt_item (id) on delete restrict,
  quantity numeric(14, 2) not null,
  primary key (product_id, part_id),
  constraint spmt_bom_quantity_check check (quantity > 0),
  constraint spmt_bom_self_check check (product_id <> part_id)
);
create index if not exists spmt_bom_part_idx on public.spmt_bom (part_id);

-- 우리 회사 정보. 발주서와 세금계산서의 공급자 칸에 쓴다.
create table if not exists public.spmt_company (
  id smallint primary key default 1,
  name text not null default 'SPMT',
  business_number text,
  representative text,
  address text,
  business_type text,
  business_item text,
  phone text,
  fax text,
  email text,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  constraint spmt_company_single_row check (id = 1)
);
insert into public.spmt_company (id) values (1) on conflict (id) do nothing;

-- 주문번호·발주번호 일련번호. 화면에서는 직접 읽지 않는다.
create table if not exists public.spmt_counter (
  counter_key text primary key,
  last_value integer not null
);

create table if not exists public.spmt_sales_order (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null,
  order_no text not null unique,
  partner_id bigint not null references public.spmt_partner (id) on delete restrict,
  order_date date not null default ((now() at time zone 'Asia/Seoul')::date),
  due_date date,
  status text not null default 'draft',
  memo text,
  shipped_at timestamptz,
  constraint spmt_sales_order_status_check
    check (status in ('draft', 'ordered', 'shipped', 'canceled'))
);
create index if not exists spmt_sales_order_status_idx
  on public.spmt_sales_order (status, order_date desc);
create index if not exists spmt_sales_order_partner_idx on public.spmt_sales_order (partner_id);

create table if not exists public.spmt_sales_order_line (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.spmt_sales_order (id) on delete cascade,
  product_id bigint not null references public.spmt_item (id) on delete restrict,
  quantity numeric(14, 2) not null,
  unit_price numeric(14, 2) not null default 0,
  constraint spmt_sales_order_line_unique unique (order_id, product_id),
  constraint spmt_sales_order_line_quantity_check check (quantity > 0),
  constraint spmt_sales_order_line_price_check check (unit_price >= 0)
);
create index if not exists spmt_sales_order_line_product_idx
  on public.spmt_sales_order_line (product_id);

create table if not exists public.spmt_purchase_order (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null,
  po_no text not null unique,
  partner_id bigint not null references public.spmt_partner (id) on delete restrict,
  status text not null default 'draft',
  sent_at timestamptz,
  sent_to text,
  memo text,
  constraint spmt_purchase_order_status_check
    check (status in ('draft', 'sent', 'partial', 'received', 'canceled'))
);
create index if not exists spmt_purchase_order_status_idx
  on public.spmt_purchase_order (status, created_at desc);
create index if not exists spmt_purchase_order_partner_idx on public.spmt_purchase_order (partner_id);

create table if not exists public.spmt_purchase_order_line (
  id bigint generated always as identity primary key,
  po_id bigint not null references public.spmt_purchase_order (id) on delete cascade,
  item_id bigint not null references public.spmt_item (id) on delete restrict,
  quantity numeric(14, 2) not null,
  unit_price numeric(14, 2) not null default 0,
  received_quantity numeric(14, 2) not null default 0,
  constraint spmt_purchase_order_line_unique unique (po_id, item_id),
  constraint spmt_purchase_order_line_quantity_check check (quantity > 0),
  constraint spmt_purchase_order_line_received_check
    check (received_quantity >= 0 and received_quantity <= quantity)
);
create index if not exists spmt_purchase_order_line_item_idx
  on public.spmt_purchase_order_line (item_id);

-- 어느 주문 때문에 만든 발주인지.
create table if not exists public.spmt_purchase_order_source (
  purchase_order_id bigint not null references public.spmt_purchase_order (id) on delete cascade,
  sales_order_id bigint not null references public.spmt_sales_order (id) on delete cascade,
  primary key (purchase_order_id, sales_order_id)
);
create index if not exists spmt_purchase_order_source_sales_idx
  on public.spmt_purchase_order_source (sales_order_id);

-- 주문에 쓰기로 잡아 둔 부품. 출고하면 재고에서 빠지고 예약은 지워진다.
create table if not exists public.spmt_stock_reservation (
  sales_order_id bigint not null references public.spmt_sales_order (id) on delete cascade,
  item_id bigint not null references public.spmt_item (id) on delete restrict,
  quantity numeric(14, 2) not null,
  primary key (sales_order_id, item_id),
  constraint spmt_stock_reservation_quantity_check check (quantity > 0)
);
create index if not exists spmt_stock_reservation_item_idx on public.spmt_stock_reservation (item_id);

-- 세금계산서. 매출(sales)은 우리가 발행하고, 매입(purchase)은 받은 것을 기록한다.
-- 발행 대행 서비스는 나중에 연결한다. provider, provider_key 는 그때 쓴다.
create table if not exists public.spmt_tax_invoice (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null,
  direction text not null,
  partner_id bigint not null references public.spmt_partner (id) on delete restrict,
  sales_order_id bigint references public.spmt_sales_order (id) on delete set null,
  purchase_order_id bigint references public.spmt_purchase_order (id) on delete set null,
  write_date date not null default ((now() at time zone 'Asia/Seoul')::date),
  item_summary text,
  supply_amount numeric(14, 0) not null default 0,
  tax_amount numeric(14, 0) not null default 0,
  status text not null,
  approval_no text,
  provider text,
  provider_key text,
  error text,
  memo text,
  constraint spmt_tax_invoice_direction_check check (direction in ('sales', 'purchase')),
  constraint spmt_tax_invoice_status_check
    check (status in ('draft', 'requested', 'issued', 'failed', 'waiting', 'received', 'canceled'))
);
create index if not exists spmt_tax_invoice_direction_idx
  on public.spmt_tax_invoice (direction, status, write_date desc);
create index if not exists spmt_tax_invoice_partner_idx on public.spmt_tax_invoice (partner_id);

-- 권한: SPMT 계정은 읽을 수 있고, 수량이 바뀌는 일은 아래 함수로만 한다.
do $$
declare
  t text;
begin
  foreach t in array array[
    'spmt_bom', 'spmt_company', 'spmt_sales_order', 'spmt_sales_order_line',
    'spmt_purchase_order', 'spmt_purchase_order_line', 'spmt_purchase_order_source',
    'spmt_stock_reservation', 'spmt_tax_invoice'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using ((select public.spmt_has_access()))',
      t || '_select', t
    );
    execute format('grant select on public.%I to chatbot_reader', t);
    execute format('drop policy if exists %I on public.%I', t || '_chatbot_select', t);
    execute format(
      'create policy %I on public.%I for select to chatbot_reader using (true)',
      t || '_chatbot_select', t
    );
  end loop;
end;
$$;

alter table public.spmt_counter enable row level security;
revoke all on public.spmt_counter from public, anon, authenticated, chatbot_reader;

-- 제품 구성은 SPMT 계정이 직접 고친다.
grant insert, update, delete on public.spmt_bom to authenticated;
drop policy if exists spmt_bom_write on public.spmt_bom;
create policy spmt_bom_write on public.spmt_bom for all to authenticated
  using ((select public.spmt_has_access()))
  with check ((select public.spmt_has_access()));

-- 회사 정보는 관리자만 고친다.
grant update on public.spmt_company to authenticated;
drop policy if exists spmt_company_update on public.spmt_company;
create policy spmt_company_update on public.spmt_company for update to authenticated
  using ((select public.spmt_is_admin()))
  with check ((select public.spmt_is_admin()));

-- 발주서의 메일 발송 표시와 메모, 세금계산서 상태는 SPMT 계정이 고친다.
grant update (status, sent_at, sent_to, memo, updated_at) on public.spmt_purchase_order to authenticated;
drop policy if exists spmt_purchase_order_update on public.spmt_purchase_order;
create policy spmt_purchase_order_update on public.spmt_purchase_order for update to authenticated
  using ((select public.spmt_has_access()))
  with check ((select public.spmt_has_access()));

grant update (status, approval_no, provider, provider_key, error, memo, write_date, updated_at)
  on public.spmt_tax_invoice to authenticated;
drop policy if exists spmt_tax_invoice_update on public.spmt_tax_invoice;
create policy spmt_tax_invoice_update on public.spmt_tax_invoice for update to authenticated
  using ((select public.spmt_has_access()))
  with check ((select public.spmt_has_access()));

-- 'SO-20261127-001' 같은 번호를 만든다.
create or replace function public.spmt_next_no(p_prefix text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  today text := to_char((now() at time zone 'Asia/Seoul')::date, 'YYYYMMDD');
  next_value integer;
begin
  insert into public.spmt_counter (counter_key, last_value)
  values (p_prefix || '-' || today, 1)
  on conflict (counter_key) do update set last_value = public.spmt_counter.last_value + 1
  returning last_value into next_value;
  return p_prefix || '-' || today || '-' || lpad(next_value::text, 3, '0');
end;
$$;
revoke all on function public.spmt_next_no(text) from public, anon, authenticated;

-- 주문 저장. p_order_id 가 없으면 새로 만들고, 있으면 작성 중인 주문만 고친다.
-- p_lines: [{"product_id": 1, "quantity": 2, "unit_price": 1000}]
create or replace function public.spmt_save_sales_order(
  p_order_id bigint,
  p_partner_id bigint,
  p_order_date date,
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
  saved_id bigint;
  current_status text;
begin
  if not public.spmt_has_access() then
    raise exception 'spmt_access_required' using errcode = '42501';
  end if;
  if p_partner_id is null or not exists (select 1 from public.spmt_partner p where p.id = p_partner_id) then
    raise exception 'spmt_partner_required' using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'spmt_lines_required' using errcode = '22023';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_lines) as x(product_id bigint, quantity numeric, unit_price numeric)
    left join public.spmt_item i on i.id = x.product_id
    where i.id is null or i.kind <> 'product' or not i.active
      or x.quantity is null or x.quantity <= 0 or coalesce(x.unit_price, 0) < 0
  ) then
    raise exception 'spmt_invalid_lines' using errcode = '22023';
  end if;

  if p_order_id is null then
    insert into public.spmt_sales_order (order_no, partner_id, order_date, due_date, memo, created_by)
    values (
      public.spmt_next_no('SO'),
      p_partner_id,
      coalesce(p_order_date, (now() at time zone 'Asia/Seoul')::date),
      p_due_date,
      nullif(btrim(coalesce(p_memo, '')), ''),
      auth.uid()
    )
    returning id into saved_id;
  else
    select o.status into current_status
    from public.spmt_sales_order o where o.id = p_order_id for update;
    if current_status is null then
      raise exception 'spmt_order_not_found' using errcode = 'P0002';
    end if;
    if current_status <> 'draft' then
      raise exception 'spmt_order_locked' using errcode = '22023';
    end if;
    update public.spmt_sales_order
    set partner_id = p_partner_id,
        order_date = coalesce(p_order_date, order_date),
        due_date = p_due_date,
        memo = nullif(btrim(coalesce(p_memo, '')), ''),
        updated_at = now()
    where id = p_order_id;
    delete from public.spmt_sales_order_line where order_id = p_order_id;
    saved_id := p_order_id;
  end if;

  insert into public.spmt_sales_order_line (order_id, product_id, quantity, unit_price)
  select saved_id, x.product_id, sum(x.quantity), max(coalesce(x.unit_price, 0))
  from jsonb_to_recordset(p_lines) as x(product_id bigint, quantity numeric, unit_price numeric)
  group by x.product_id;

  return saved_id;
end;
$$;

-- 고른 주문들에 필요한 부품과, 지금 쓸 수 있는 수량.
-- 쓸 수 있는 수량 = 현재고 + 입고 예정(열린 발주) - 다른 주문이 잡아 둔 예약
create or replace function public.spmt_plan_parts(p_order_ids bigint[])
returns table (
  item_id bigint,
  item_name text,
  sku text,
  unit text,
  unit_price numeric,
  supplier_id bigint,
  supplier_name text,
  required numeric,
  stock numeric,
  incoming numeric,
  reserved numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.spmt_has_access() then
    raise exception 'spmt_access_required' using errcode = '42501';
  end if;

  return query
  with need as (
    select b.part_id, sum(l.quantity * b.quantity) as required
    from public.spmt_sales_order o
    join public.spmt_sales_order_line l on l.order_id = o.id
    join public.spmt_bom b on b.product_id = l.product_id
    where o.id = any (p_order_ids) and o.status = 'draft'
    group by b.part_id
  ),
  coming as (
    select pl.item_id, sum(pl.quantity - pl.received_quantity) as incoming
    from public.spmt_purchase_order_line pl
    join public.spmt_purchase_order po on po.id = pl.po_id
    where po.status in ('draft', 'sent', 'partial')
    group by pl.item_id
  ),
  held as (
    select r.item_id, sum(r.quantity) as reserved
    from public.spmt_stock_reservation r
    join public.spmt_sales_order o on o.id = r.sales_order_id
    where o.status = 'ordered'
    group by r.item_id
  )
  select i.id, i.name, i.sku, i.unit, i.unit_price, i.supplier_id, p.name,
         need.required, i.quantity, coalesce(coming.incoming, 0), coalesce(held.reserved, 0)
  from need
  join public.spmt_item i on i.id = need.part_id
  left join public.spmt_partner p on p.id = i.supplier_id
  left join coming on coming.item_id = i.id
  left join held on held.item_id = i.id
  order by p.name nulls first, i.name;
end;
$$;

-- 주문들을 발주로 넘긴다. 필요한 부품은 주문별로 예약하고,
-- p_lines 의 주문 수량을 부품의 매입처별로 묶어 발주서를 만든다.
-- p_lines: [{"item_id": 1, "quantity": 3}]  (0이면 재고만 쓰고 주문하지 않음)
create or replace function public.spmt_create_purchase_orders(p_order_ids bigint[], p_lines jsonb)
returns bigint[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  wanted bigint[] := array(select distinct unnest(p_order_ids));
  draft_count integer;
  missing text;
  supplier record;
  po bigint;
  created bigint[] := '{}';
begin
  if not public.spmt_has_access() then
    raise exception 'spmt_access_required' using errcode = '42501';
  end if;
  if coalesce(cardinality(wanted), 0) = 0 then
    raise exception 'spmt_orders_required' using errcode = '22023';
  end if;

  perform 1 from public.spmt_sales_order o where o.id = any (wanted) order by o.id for update;
  select count(*) into draft_count
  from public.spmt_sales_order o where o.id = any (wanted) and o.status = 'draft';
  if draft_count <> cardinality(wanted) then
    raise exception 'spmt_orders_not_draft' using errcode = '22023';
  end if;

  select string_agg(distinct i.name, ', ') into missing
  from public.spmt_sales_order_line l
  join public.spmt_item i on i.id = l.product_id
  where l.order_id = any (wanted)
    and not exists (select 1 from public.spmt_bom b where b.product_id = l.product_id);
  if missing is not null then
    raise exception 'spmt_product_without_parts:%', missing using errcode = '22023';
  end if;

  if p_lines is not null and jsonb_typeof(p_lines) <> 'array' then
    raise exception 'spmt_invalid_lines' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as x(item_id bigint, quantity numeric)
    left join public.spmt_item i on i.id = x.item_id
    where x.quantity is null or x.quantity < 0 or (x.quantity > 0 and (i.id is null or i.kind <> 'part'))
  ) then
    raise exception 'spmt_invalid_lines' using errcode = '22023';
  end if;

  select string_agg(distinct i.name, ', ') into missing
  from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as x(item_id bigint, quantity numeric)
  join public.spmt_item i on i.id = x.item_id
  where x.quantity > 0 and i.supplier_id is null;
  if missing is not null then
    raise exception 'spmt_part_without_supplier:%', missing using errcode = '22023';
  end if;

  insert into public.spmt_stock_reservation (sales_order_id, item_id, quantity)
  select l.order_id, b.part_id, sum(l.quantity * b.quantity)
  from public.spmt_sales_order_line l
  join public.spmt_bom b on b.product_id = l.product_id
  where l.order_id = any (wanted)
  group by l.order_id, b.part_id;

  for supplier in
    select distinct i.supplier_id as id
    from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as x(item_id bigint, quantity numeric)
    join public.spmt_item i on i.id = x.item_id
    where x.quantity > 0
    order by 1
  loop
    insert into public.spmt_purchase_order (po_no, partner_id, created_by)
    values (public.spmt_next_no('PO'), supplier.id, auth.uid())
    returning id into po;

    insert into public.spmt_purchase_order_line (po_id, item_id, quantity, unit_price)
    select po, x.item_id, sum(x.quantity), max(i.unit_price)
    from jsonb_to_recordset(p_lines) as x(item_id bigint, quantity numeric)
    join public.spmt_item i on i.id = x.item_id
    where x.quantity > 0 and i.supplier_id = supplier.id
    group by x.item_id;

    insert into public.spmt_purchase_order_source (purchase_order_id, sales_order_id)
    select po, unnest(wanted);

    created := created || po;
  end loop;

  update public.spmt_sales_order
  set status = 'ordered', updated_at = now()
  where id = any (wanted);

  return created;
end;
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
    select 'purchase', po.partner_id, po.id,
           min(i.name) || case when count(*) > 1 then ' 외 ' || (count(*) - 1) || '건' else '' end,
           round(sum(pl.received_quantity * pl.unit_price)),
           round(sum(pl.received_quantity * pl.unit_price) * 0.1),
           'waiting', auth.uid()
    from public.spmt_purchase_order_line pl
    join public.spmt_item i on i.id = pl.item_id
    where pl.po_id = p_po_id;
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
  select 'sales', so.partner_id, so.id,
         min(i.name) || case when count(*) > 1 then ' 외 ' || (count(*) - 1) || '건' else '' end,
         round(sum(l.quantity * l.unit_price)),
         round(sum(l.quantity * l.unit_price) * 0.1),
         'draft', auth.uid()
  from public.spmt_sales_order_line l
  join public.spmt_item i on i.id = l.product_id
  where l.order_id = p_order_id
  returning id into invoice;

  return invoice;
end;
$$;

-- 주문 취소. 출고 전 주문만 취소하고 예약을 푼다. 이미 만든 발주는 따로 취소한다.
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
  update public.spmt_sales_order set status = 'canceled', updated_at = now() where id = p_order_id;
end;
$$;

-- 발주 취소. 하나도 들어오지 않은 발주만 취소한다.
create or replace function public.spmt_cancel_purchase_order(p_po_id bigint)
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
  select status into current_status from public.spmt_purchase_order where id = p_po_id for update;
  if current_status is null then
    raise exception 'spmt_po_not_found' using errcode = 'P0002';
  end if;
  if current_status not in ('draft', 'sent') then
    raise exception 'spmt_po_locked' using errcode = '22023';
  end if;
  update public.spmt_purchase_order set status = 'canceled', updated_at = now() where id = p_po_id;
end;
$$;

-- 품목·거래처 삭제는 주문, 발주, 제품 구성에 쓰인 적이 없을 때만 한다.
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
  if exists (select 1 from public.spmt_bom b where b.part_id = p_item_id)
     or exists (select 1 from public.spmt_sales_order_line l where l.product_id = p_item_id)
     or exists (select 1 from public.spmt_purchase_order_line l where l.item_id = p_item_id)
     or exists (select 1 from public.spmt_stock_reservation r where r.item_id = p_item_id) then
    raise exception 'spmt_item_in_use' using errcode = '23503';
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

  if exists (select 1 from public.spmt_sales_order o where o.partner_id = p_partner_id)
     or exists (select 1 from public.spmt_purchase_order o where o.partner_id = p_partner_id)
     or exists (select 1 from public.spmt_tax_invoice t where t.partner_id = p_partner_id) then
    raise exception 'spmt_partner_in_use' using errcode = '23503';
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

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.spmt_save_sales_order(bigint, bigint, date, date, text, jsonb)',
    'public.spmt_plan_parts(bigint[])',
    'public.spmt_create_purchase_orders(bigint[], jsonb)',
    'public.spmt_receive_purchase(bigint, jsonb)',
    'public.spmt_ship_sales_order(bigint)',
    'public.spmt_cancel_sales_order(bigint)',
    'public.spmt_cancel_purchase_order(bigint)'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;

commit;
