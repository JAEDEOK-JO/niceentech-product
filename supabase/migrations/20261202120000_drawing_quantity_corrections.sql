-- AI가 확정하지 못한 파이프에 사람이 입력한 정답과, 그 정답으로 AI가 만든 판독 규칙
create table if not exists public.drawing_quantity_corrections (
  id bigint generated always as identity primary key,
  run_id bigint not null references public.drawing_quantity_runs(id) on delete cascade,
  record_key text not null,
  answer text not null,
  learned_rule text,
  created_by uuid,
  created_by_name text,
  created_at timestamptz not null default now()
);

create index if not exists drawing_quantity_corrections_run_idx
  on public.drawing_quantity_corrections (run_id, created_at);

alter table public.drawing_quantity_corrections enable row level security;

revoke all on table public.drawing_quantity_corrections from public, anon, authenticated;
grant select on table public.drawing_quantity_corrections to authenticated;

drop policy if exists drawing_quantity_corrections_select on public.drawing_quantity_corrections;
create policy drawing_quantity_corrections_select
  on public.drawing_quantity_corrections for select to authenticated
  using ((select public.is_active_member()));

-- 규칙이 어떤 정답에서 나왔는지 남긴다
alter table public.drawing_quantity_rules add column if not exists source text;
