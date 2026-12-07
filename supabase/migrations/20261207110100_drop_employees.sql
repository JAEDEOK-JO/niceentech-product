-- 옛 직원 목록(employees)을 지운다. 지우기 전에 backup 스키마에 사본을 남긴다.
-- 작업시간 기록(daily_work_hours)은 그대로 두고 employees와의 연결만 끊는다 (employee_id 값은 남는다).
-- 20261207110000_profiles_employee_details.sql을 먼저 실행한다.
begin;

create schema if not exists backup;
revoke all on schema backup from public, anon, authenticated;

create table backup.employees_20261207 as table public.employees;

alter table public.daily_work_hours drop constraint if exists daily_work_hours_employee_id_fkey;

drop table public.employees;

commit;
