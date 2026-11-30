-- 포상금 월별 입금 기록. super_admin 만 보고 바꾼다.

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.activate is true
      and p.role::text = 'super_admin'
  )
$$;

revoke execute on function public.is_super_admin() from public, anon;
grant execute on function public.is_super_admin() to authenticated;

create table public.worker_reward_payments (
  user_id uuid not null references public.profiles(id) on delete cascade,
  reward_month date not null check (extract(day from reward_month) = 1),
  amount integer not null check (amount >= 0),
  paid_at timestamptz not null default now(),
  paid_by uuid default auth.uid() references public.profiles(id) on delete set null,
  primary key (user_id, reward_month)
);

create index worker_reward_payments_month_idx on public.worker_reward_payments (reward_month);

alter table public.worker_reward_payments enable row level security;

revoke all on public.worker_reward_payments from public, anon;
revoke truncate, references, trigger on public.worker_reward_payments from authenticated;
grant select, insert, update, delete on public.worker_reward_payments to authenticated;

create policy worker_reward_payments_super_admin on public.worker_reward_payments
  for all to authenticated
  using ((select public.is_active_member()) and (select public.is_super_admin()))
  with check ((select public.is_active_member()) and (select public.is_super_admin()));
