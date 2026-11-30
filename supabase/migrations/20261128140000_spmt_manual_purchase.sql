-- 발주관리에서 직접 발주서를 만든다. 소모품(테프론, 용접봉)처럼 주문과 상관없이 사는 부품용.
-- 주문으로 자동으로 만든 발주서와 같은 표에 들어가고, 관련 주문만 없다.
begin;

set local lock_timeout = '5s';

-- 요청 납기. 비우면 관련 주문의 가장 빠른 납기를 쓴다.
alter table public.spmt_purchase_order add column if not exists due_date date;

-- p_lines: [{"item_id": 1, "quantity": 10, "unit_price": 1500}]  (부가세 포함 단가)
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
    from jsonb_to_recordset(p_lines) as x(item_id bigint, quantity numeric, unit_price numeric)
    left join public.spmt_item i on i.id = x.item_id
    where i.id is null or i.kind <> 'part' or x.quantity is null or x.quantity <= 0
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
  group by x.item_id;

  return po;
end;
$$;

revoke all on function public.spmt_create_purchase_order(bigint, date, text, jsonb) from public, anon;
grant execute on function public.spmt_create_purchase_order(bigint, date, text, jsonb) to authenticated;

commit;
