-- 주문·발주 번호를 짧게: 'SO-20261127-001' → 'SO-261127-001'.
-- 일련번호 키(spmt_counter.counter_key)는 그대로 'SO-20261127' 을 써서 오늘 번호가 이어진다.
create or replace function public.spmt_next_no(p_prefix text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  seoul_today date := (now() at time zone 'Asia/Seoul')::date;
  next_value integer;
begin
  insert into public.spmt_counter (counter_key, last_value)
  values (p_prefix || '-' || to_char(seoul_today, 'YYYYMMDD'), 1)
  on conflict (counter_key) do update set last_value = public.spmt_counter.last_value + 1
  returning last_value into next_value;
  return p_prefix || '-' || to_char(seoul_today, 'YYMMDD') || '-' || lpad(next_value::text, 3, '0');
end;
$$;
revoke all on function public.spmt_next_no(text) from public, anon, authenticated;

-- 이미 만든 번호도 같은 모양으로 바꾼다.
update public.spmt_sales_order
set order_no = regexp_replace(order_no, '^([A-Z]+)-20(\d{6})-', '\1-\2-')
where order_no ~ '^[A-Z]+-20\d{6}-';

update public.spmt_purchase_order
set po_no = regexp_replace(po_no, '^([A-Z]+)-20(\d{6})-', '\1-\2-')
where po_no ~ '^[A-Z]+-20\d{6}-';
