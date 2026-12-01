-- 챗봇 메모에 사용자가 가르친 업무 규칙(rule)을 넣는다.
-- 메모는 로그인한 직원 모두 보고, 추가, 수정, 삭제는 super_admin 만 한다.
-- 채팅으로 가르친 규칙은 Edge Function 이 service_role 로 저장한다.

alter table public.chatbot_notes drop constraint chatbot_notes_kind_check;
alter table public.chatbot_notes
  add constraint chatbot_notes_kind_check check (kind in ('value', 'learned', 'rule'));

alter table public.chatbot_notes
  add column if not exists created_by uuid references auth.users (id) on delete set null;

create unique index if not exists chatbot_notes_rule_topic_key
  on public.chatbot_notes (topic) where kind = 'rule';

drop policy if exists chatbot_notes_admin_select on public.chatbot_notes;
drop policy if exists chatbot_notes_admin_delete on public.chatbot_notes;

create policy chatbot_notes_member_select on public.chatbot_notes
  for select to authenticated
  using ((select public.is_active_member()));

create policy chatbot_notes_super_admin_insert on public.chatbot_notes
  for insert to authenticated
  with check ((select public.is_super_admin()));

create policy chatbot_notes_super_admin_update on public.chatbot_notes
  for update to authenticated
  using ((select public.is_super_admin()))
  with check ((select public.is_super_admin()));

create policy chatbot_notes_super_admin_delete on public.chatbot_notes
  for delete to authenticated
  using ((select public.is_super_admin()));

grant select, insert, update, delete on public.chatbot_notes to authenticated;

insert into public.chatbot_notes (kind, topic, note, keywords, source_question)
values (
  'rule',
  '월 목표 매출',
  '회사의 월 목표 매출은 6억원이다. 여러 달이면 달 수만큼 곱한다. 목표를 물으면 목표, 실적, 달성률, 미달 원인을 함께 답한다.',
  array['목표', '목표 매출', '달성률', '매출'],
  '11월 목표매출'
)
on conflict (topic) where kind = 'rule' do nothing;
