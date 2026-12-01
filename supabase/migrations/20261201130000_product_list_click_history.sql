-- 생산계획표 상태 칸 변경 기록
create table if not exists public.product_list_click_history (
  id bigint generated always as identity primary key,
  product_list_id bigint not null,
  company text,
  place text,
  area text,
  initial text,
  field text not null,
  field_label text not null,
  old_value text,
  new_value text,
  changed_by uuid,
  changed_by_name text,
  changed_at timestamptz not null default now()
);

create index if not exists product_list_click_history_changed_at_idx
  on public.product_list_click_history (changed_at desc);
create index if not exists product_list_click_history_product_list_id_idx
  on public.product_list_click_history (product_list_id, changed_at desc);

alter table public.product_list_click_history enable row level security;

revoke all on table public.product_list_click_history from public, anon, authenticated;
grant select on table public.product_list_click_history to authenticated;

drop policy if exists product_list_click_history_select on public.product_list_click_history;
create policy product_list_click_history_select
  on public.product_list_click_history
  for select
  to authenticated
  using ((select public.is_active_member()));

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
        product_list_id, company, place, area, initial,
        field, field_label, old_value, new_value,
        changed_by, changed_by_name
      ) values (
        new.id, new.company, new.place, new.area, new.initial,
        item.field, item.label, old_row ->> item.field, new_row ->> item.field,
        actor, actor_name
      );
    end if;
  end loop;

  return null;
end;
$$;

revoke execute on function public.log_product_list_click_history() from public, anon, authenticated;

drop trigger if exists product_list_click_history_trigger on public.product_list;
create trigger product_list_click_history_trigger
  after update of worker_t, worker_nasa, worker_main, worker_welding, shipment, ahn, drawing_date, stamp, nasa_mark
  on public.product_list
  for each row
  execute function public.log_product_list_click_history();
