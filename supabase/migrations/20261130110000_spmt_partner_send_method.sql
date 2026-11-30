-- 매입처마다 발주서를 받는 방법. 기본은 이메일이고, 팩스나 이메일·팩스 함께로 바꿀 수 있다.
begin;

set local lock_timeout = '5s';

alter table public.spmt_partner
  add column if not exists po_send_method text not null default 'email';
alter table public.spmt_partner drop constraint if exists spmt_partner_po_send_method_check;
alter table public.spmt_partner
  add constraint spmt_partner_po_send_method_check check (po_send_method in ('email', 'fax', 'email_fax'));

-- 챗봇은 컬럼 단위로 읽는다. 민감한 값이 아니므로 읽기를 연다.
grant select (po_send_method) on public.spmt_partner to chatbot_reader;

commit;
