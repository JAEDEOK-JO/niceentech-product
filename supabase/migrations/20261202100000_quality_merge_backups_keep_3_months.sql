-- 합치기 취소용 백업을 3개월 동안 보관한다
SELECT cron.schedule(
  'quality-merge-backups-cleanup',
  '0 18 * * *',
  $$DELETE FROM public.quality_merge_backups WHERE created_at < now() - interval '3 months'$$
);
