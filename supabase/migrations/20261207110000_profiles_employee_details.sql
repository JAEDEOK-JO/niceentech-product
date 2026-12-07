-- 옛 직원 목록(employees)에만 있던 국적·입사일·구분·귀국휴가를 profiles로 옮기고,
-- 입사 기념일 연차 초기화를 profiles.hire_date와 attendance_annual_quota 기준으로 바꾼다.
begin;

alter table public.profiles
  add column if not exists nationality text,
  add column if not exists hire_date date,
  add column if not exists is_full_time boolean not null default true,
  add column if not exists home_leave_start date,
  add column if not exists home_leave_end date;

-- employees 한 명당 작업자 계정이 정확히 하나로 맞을 때만 옮긴다 (사번이 같으면 사번, 아니면 공백 뺀 이름)
with candidates as (
  select e.id as employee_id, p.id as profile_id,
         case when nullif(e.employee_code, '') is not null and p.employee_code = e.employee_code then 1 else 2 end as rank
  from public.employees e
  join public.profiles p on p.role::text = '작업자'
   and ((nullif(e.employee_code, '') is not null and p.employee_code = e.employee_code)
     or replace(p.name, ' ', '') = replace(e.name, ' ', ''))
),
best as (
  select employee_id, min(rank) as rank from candidates group by employee_id
),
unique_match as (
  select c.employee_id, min(c.profile_id::text)::uuid as profile_id
  from candidates c join best b on b.employee_id = c.employee_id and b.rank = c.rank
  group by c.employee_id
  having count(*) = 1
)
update public.profiles p
set nationality = coalesce(p.nationality, nullif(e.nationality, '')),
    hire_date = coalesce(p.hire_date, e.hire_date),
    is_full_time = coalesce(e.is_full_time, p.is_full_time),
    home_leave_start = coalesce(p.home_leave_start, e.home_leave_start),
    home_leave_end = coalesce(p.home_leave_end, e.home_leave_end)
from unique_match m
join public.employees e on e.id = m.employee_id
where p.id = m.profile_id;

-- 같은 해에 두 번 초기화하지 않도록 초기화한 날을 남긴다
alter table public.attendance_annual_quota
  add column if not exists anniversary_reset_on date;

-- 입사 후 1년이 지난 작업자는 입사 기념일에 올해 남은 연차를 15일로 맞춘다
create or replace function public.reset_annual_leave_on_anniversary()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  affected integer := 0;
  today date := (now() at time zone 'Asia/Seoul')::date;
  this_year smallint := extract(year from today)::smallint;
  person record;
begin
  for person in
    select p.id, p.name, coalesce(nullif(p.assigned_department, ''), p.department, '') as department
    from public.profiles p
    where p.role::text = '작업자'
      and p.activate is true
      and p.hire_date is not null
      and extract(year from p.hire_date) < extract(year from today)
      and extract(month from p.hire_date) = extract(month from today)
      and extract(day from p.hire_date) = extract(day from today)
  loop
    update public.attendance_annual_quota q
    set total_days = q.used_days + 15,
        anniversary_reset_on = today,
        updated_at = now()
    where q.user_id = person.id
      and q.year = this_year
      and q.anniversary_reset_on is distinct from today;

    if not found and not exists (
      select 1 from public.attendance_annual_quota where user_id = person.id and year = this_year
    ) then
      insert into public.attendance_annual_quota (user_id, user_name, department, year, total_days, used_days, anniversary_reset_on)
      values (person.id, person.name, person.department, this_year, 15, 0, today);
    end if;

    affected := affected + 1;
  end loop;

  return affected;
end;
$function$;

revoke all on function public.reset_annual_leave_on_anniversary() from public, anon, authenticated;

commit;
