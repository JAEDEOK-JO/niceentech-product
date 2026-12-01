-- 생산계획표 클릭 히스토리: 3개월 지난 기록을 매일 새벽 3시 10분(KST)에 삭제
select cron.schedule(
  'product-list-click-history-cleanup',
  '10 18 * * *',
  $$DELETE FROM public.product_list_click_history WHERE changed_at < now() - interval '3 months'$$
);
