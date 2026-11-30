-- 작업자가 자기 포상금 입금 기록만 본다. 쓰기는 super_admin 정책만 허용한다.

create policy worker_reward_payments_own_select on public.worker_reward_payments
  for select to authenticated
  using ((select public.is_active_member()) and user_id = (select auth.uid()));
