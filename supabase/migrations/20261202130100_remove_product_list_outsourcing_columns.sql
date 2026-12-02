-- 보류: 생산계획 21행의 외주 표시 값이 함께 지워진다 (backup.product_list_outsourcing_20261202에 사본 있음).
-- 1.9.11 이하 데스크톱 앱은 이 컬럼을 조회하므로, 1.9.12 이상으로 모두 업데이트한 뒤에 실행한다.
alter table public.product_list drop column outsourcing_company_id;
alter table public.product_list drop column outsourcing;
alter table public.product_list_test drop column outsourcing_company_id;
alter table public.product_list_test drop column outsourcing;
