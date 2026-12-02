-- 도면 수량 판독 규칙: AI가 도면을 읽을 때 기본 규칙과 함께 넣는다
create table if not exists public.drawing_quantity_rules (
  id bigint generated always as identity primary key,
  company text,
  rule text not null check (length(btrim(rule)) > 0),
  created_by uuid default auth.uid(),
  created_by_name text,
  created_at timestamptz not null default now()
);

create index if not exists drawing_quantity_rules_company_idx
  on public.drawing_quantity_rules (company, created_at);

alter table public.drawing_quantity_rules enable row level security;

revoke all on table public.drawing_quantity_rules from public, anon, authenticated;
grant select, insert, delete on table public.drawing_quantity_rules to authenticated;

drop policy if exists drawing_quantity_rules_select on public.drawing_quantity_rules;
create policy drawing_quantity_rules_select
  on public.drawing_quantity_rules for select to authenticated
  using ((select public.is_active_member()));

drop policy if exists drawing_quantity_rules_insert on public.drawing_quantity_rules;
create policy drawing_quantity_rules_insert
  on public.drawing_quantity_rules for insert to authenticated
  with check ((select public.is_active_member()));

drop policy if exists drawing_quantity_rules_delete on public.drawing_quantity_rules;
create policy drawing_quantity_rules_delete
  on public.drawing_quantity_rules for delete to authenticated
  using ((select public.is_active_member()));
