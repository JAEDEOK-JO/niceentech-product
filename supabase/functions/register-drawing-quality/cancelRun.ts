import type { SupabaseClient } from 'npm:@supabase/supabase-js'
import { setDrawingQuantityState } from './finalizeRun.ts'
import { cancelBackgroundResponse } from './openaiResponses.ts'
import { failureMessage } from './resultMessage.ts'
import { ACTIVE_RUN_STATES } from './runStore.ts'

// 파악 중인 도면을 멈추고 실패로 끝낸다. 다시 하려면 재확인을 누른다.
export async function cancelRun(supabase: SupabaseClient, runId: number) {
  const now = new Date().toISOString()
  const message = failureMessage('canceled')
  const stopped = await supabase
    .from('drawing_quantity_runs')
    .update({ state: 'failed', error: 'canceled', result_message: message, finished_at: now, updated_at: now })
    .eq('id', runId)
    .in('state', [...ACTIVE_RUN_STATES])
    .or(`locked_until.is.null,locked_until.lt.${now}`)
    .select('id, drawing_pdf_id')
  if (stopped.error) throw new Error(stopped.error.message)

  const run = stopped.data?.[0]
  if (!run) {
    const current = await supabase.from('drawing_quantity_runs').select('state').eq('id', runId).maybeSingle()
    if (!current.data) return 'missing' as const
    return (ACTIVE_RUN_STATES as readonly string[]).includes(String(current.data.state)) ? 'locked' as const : 'finished' as const
  }

  const open = await supabase
    .from('drawing_quantity_tasks')
    .select('id, response_id')
    .eq('run_id', runId)
    .in('state', ['queued', 'submitted'])
  for (const task of open.data ?? []) {
    if (task.response_id) await cancelBackgroundResponse(String(task.response_id))
  }
  await supabase
    .from('drawing_quantity_tasks')
    .update({ state: 'failed', error: 'canceled', finished_at: now, updated_at: now })
    .eq('run_id', runId)
    .in('state', ['queued', 'submitted'])

  await setDrawingQuantityState(supabase, run.drawing_pdf_id == null ? null : Number(run.drawing_pdf_id), 'failed', message)
  return 'canceled' as const
}
