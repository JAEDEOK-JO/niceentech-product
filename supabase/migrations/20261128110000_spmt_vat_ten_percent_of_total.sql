-- 부가세는 합계(부가세 포함)의 10%로, 공급가액은 나머지로 둔다.
-- 예: 합계 1,000,000원 → 공급가액 900,000원 + 부가세 100,000원.
-- 앱 계산은 src/lib/vat.ts 의 splitVat 와 같다.
create or replace function public.spmt_split_vat(p_total numeric)
returns table (supply numeric, tax numeric)
language sql
immutable
set search_path = ''
as $$
  select round(p_total) - round(round(p_total) * 0.1), round(round(p_total) * 0.1)
$$;
