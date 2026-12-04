-- 근태 부서장·경유·최종 승인을 계정별 권한 대신 super_admin 역할로 판단한다.
-- 계정별로 준 승인 권한 행을 지운다 (부서 범위·부서 계정·포상 제외·용접일정 권한은 그대로 둔다).
delete from public.user_capability_grants
where capability in ('attendance_dept_head', 'attendance_gyeongyu', 'attendance_final');
