-- 주문 저장 전에 미리 보기: 제품 재고로 몇 대를 쓰고 몇 대를 만들어야 하는지,
-- 만들 대수에 들어가는 부품이 지금 쓸 수 있는 수량보다 모자란지. 아무것도 바꾸지 않는다.
-- p_lines: [{"product_id": 1, "quantity": 2}]
-- 쓸 수 있는 부품 = 현재고 + 입고 예정(열린 발주) - 이미 잡힌 제작·예약 수요
create or replace function public.spmt_preview_sales_order(p_lines jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not public.spmt_has_access() then
    raise exception 'spmt_access_required' using errcode = '42501';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    return jsonb_build_object('products', '[]'::jsonb, 'parts', '[]'::jsonb);
  end if;

  with wanted as (
    select x.product_id, sum(x.quantity) as quantity
    from jsonb_to_recordset(p_lines) as x(product_id bigint, quantity numeric)
    where x.quantity > 0
    group by x.product_id
  ),
  products as (
    select i.id, i.name, w.quantity,
           greatest(i.quantity - coalesce((
             select sum(r.quantity) from public.spmt_stock_reservation r where r.item_id = i.id
           ), 0), 0) as free,
           exists (select 1 from public.spmt_bom b where b.product_id = i.id) as has_parts
    from wanted w
    join public.spmt_item i on i.id = w.product_id and i.kind = 'product'
  ),
  plan as (
    select p.*, least(p.free, p.quantity) as from_stock, p.quantity - least(p.free, p.quantity) as build
    from products p
  ),
  new_need as (
    select b.part_id as item_id, sum(pl.build * b.quantity) as qty
    from plan pl
    join public.spmt_bom b on b.product_id = pl.id
    where pl.build > 0
    group by b.part_id
  ),
  old_need as (
    select d.item_id, sum(d.qty) as qty
    from (
      select b.part_id as item_id, bu.quantity * b.quantity as qty
      from public.spmt_build bu
      join public.spmt_bom b on b.product_id = bu.product_id
      where bu.status = 'planned'
      union all
      select r.item_id, r.quantity
      from public.spmt_stock_reservation r
      join public.spmt_item i on i.id = r.item_id
      where i.kind = 'part'
    ) d
    group by d.item_id
  ),
  coming as (
    select pl.item_id, sum(pl.quantity - pl.received_quantity) as qty
    from public.spmt_purchase_order_line pl
    join public.spmt_purchase_order po on po.id = pl.po_id
    where po.status in ('draft', 'sent', 'partial')
    group by pl.item_id
  ),
  parts as (
    select i.id, i.name, i.unit, s.name as supplier_name, n.qty as required,
           i.quantity + coalesce(c.qty, 0) - coalesce(o.qty, 0) as available
    from new_need n
    join public.spmt_item i on i.id = n.item_id
    left join coming c on c.item_id = i.id
    left join old_need o on o.item_id = i.id
    left join public.spmt_partner s on s.id = i.supplier_id
  )
  select jsonb_build_object(
    'products', coalesce((
      select jsonb_agg(jsonb_build_object(
        'product_id', pl.id, 'name', pl.name, 'quantity', pl.quantity, 'free', pl.free,
        'from_stock', pl.from_stock, 'build', pl.build, 'has_parts', pl.has_parts
      ) order by pl.name)
      from plan pl
    ), '[]'::jsonb),
    'parts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'item_id', p.id, 'name', p.name, 'unit', p.unit, 'supplier_name', p.supplier_name,
        'required', p.required, 'available', p.available,
        'shortage', greatest(p.required - greatest(p.available, 0), 0)
      ) order by greatest(p.required - greatest(p.available, 0), 0) desc, p.name)
      from parts p
    ), '[]'::jsonb)
  )
  into result;

  return result;
end;
$$;

revoke all on function public.spmt_preview_sales_order(jsonb) from public, anon;
grant execute on function public.spmt_preview_sales_order(jsonb) to authenticated;
