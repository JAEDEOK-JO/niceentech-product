-- 연차계 문서에 찍히는 경유·부서장 이름. 시작일부터 그 이름을 쓴다.
-- department가 빈 값이면 모든 부서 기본값이고, 부서를 넣으면 그 부서만 따로 쓴다 (부서장).
create table public.attendance_signers (
  id bigint generated always as identity primary key,
  role text not null check (role in ('경유', '부서장')),
  department text not null default '',
  name text not null check (length(trim(name)) > 0),
  start_date date not null,
  created_at timestamptz not null default now(),
  unique (role, department, start_date)
);

create index attendance_signers_role_idx on public.attendance_signers (role, department, start_date desc);

alter table public.attendance_signers enable row level security;

revoke all on public.attendance_signers from public, anon;
grant select, insert, update, delete on public.attendance_signers to authenticated;

create policy active_member_only on public.attendance_signers as restrictive for all to authenticated
  using ((select public.is_active_member())) with check ((select public.is_active_member()));

create policy attendance_signers_select on public.attendance_signers
  for select to authenticated
  using (true);

create policy attendance_signers_insert on public.attendance_signers
  for insert to authenticated
  with check (exists (select 1 from public.profiles where id = auth.uid() and role::text = 'super_admin'));

create policy attendance_signers_update on public.attendance_signers
  for update to authenticated
  using (exists (select 1 from public.profiles where id = auth.uid() and role::text = 'super_admin'))
  with check (exists (select 1 from public.profiles where id = auth.uid() and role::text = 'super_admin'));

create policy attendance_signers_delete on public.attendance_signers
  for delete to authenticated
  using (exists (select 1 from public.profiles where id = auth.uid() and role::text = 'super_admin'));

-- 지금까지 코드에 고정되어 있던 이름
insert into public.attendance_signers (role, department, name, start_date) values
  ('경유', '', '이지형', '2000-01-01'),
  ('경유', '', '최여화', '2026-12-01'),
  ('부서장', '', '조재덕', '2000-01-01'),
  ('부서장', '용접부', '김동완', '2000-01-01'),
  ('부서장', 'CNC', '김동완', '2000-01-01'),
  ('부서장', 'CNC부', '김동완', '2000-01-01');
