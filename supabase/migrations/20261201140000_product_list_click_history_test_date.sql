-- 클릭 히스토리를 생산계획표 검수일(test_date)별로 저장
alter table public.product_list_click_history
  add column if not exists test_date text;

update public.product_list_click_history h
set test_date = p.test_date
from public.product_list p
where p.id = h.product_list_id
  and h.test_date is null;

create index if not exists product_list_click_history_test_date_idx
  on public.product_list_click_history (test_date, changed_at desc);

create or replace function public.log_product_list_click_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_row jsonb := to_jsonb(old);
  new_row jsonb := to_jsonb(new);
  actor uuid := auth.uid();
  actor_name text;
  item record;
begin
  if actor is not null then
    select p.name into actor_name from public.profiles p where p.id = actor;
  end if;

  for item in
    select * from (values
      ('worker_t', '생산'),
      ('worker_nasa', '나사'),
      ('worker_main', '메인'),
      ('worker_welding', '용접'),
      ('shipment', '출하'),
      ('ahn', '배포확인'),
      ('drawing_date', '도면배포'),
      ('stamp', '증지'),
      ('nasa_mark', '나사표시')
    ) as t(field, label)
  loop
    if (old_row -> item.field) is distinct from (new_row -> item.field) then
      insert into public.product_list_click_history (
        product_list_id, test_date, company, place, area, initial,
        field, field_label, old_value, new_value,
        changed_by, changed_by_name
      ) values (
        new.id, new.test_date, new.company, new.place, new.area, new.initial,
        item.field, item.label, old_row ->> item.field, new_row ->> item.field,
        actor, actor_name
      );
    end if;
  end loop;

  return null;
end;
$$;

revoke execute on function public.log_product_list_click_history() from public, anon, authenticated;
