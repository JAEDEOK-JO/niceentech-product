import type { SupabaseClient } from 'npm:@supabase/supabase-js'
import { setDrawingQuantityState } from './finalizeRun.ts'
import { cancelBackgroundResponse, QUANTITY_MODEL, QUANTITY_REASONING_EFFORT } from './openaiResponses.ts'

const RETRY_STATES = ['failed', 'review', 'done', 'held']

export async function retryRun(supabase: SupabaseClient, runId: number, qualityListId: number | null = null) {
  const current = await supabase
    .from('drawing_quantity_runs')
    .select('id, state, drawing_pdf_id')
    .eq('id', runId)
    .maybeSingle()
  if (current.error) throw new Error(current.error.message)
  if (!current.data) return 'missing' as const
  if (!RETRY_STATES.includes(String(current.data.state))) return 'busy' as const

  const open = await supabase
    .from('drawing_quantity_tasks')
    .select('response_id')
    .eq('run_id', runId)
    .eq('state', 'submitted')
  for (const task of open.data ?? []) {
    if (task.response_id) await cancelBackgroundResponse(String(task.response_id))
  }

  const removed = await supabase.from('drawing_quantity_tasks').delete().eq('run_id', runId)
  if (removed.error) throw new Error(removed.error.message)

  const now = new Date().toISOString()
  const claimed = await supabase
    .from('drawing_quantity_runs')
    .update({
      state: 'pending',
      start_after: now,
      locked_until: null,
      page_count: null,
      pages: [],
      shared_notes: [],
      records: [],
      error: null,
      result_message: null,
      finished_at: null,
      model: QUANTITY_MODEL,
      reasoning_effort: QUANTITY_REASONING_EFFORT,
      updated_at: now,
      ...(qualityListId ? { quality_list_id: qualityListId, insert_quality: true } : {}),
    })
    .eq('id', runId)
    .in('state', RETRY_STATES)
    .select('id')
  if (claimed.error) throw new Error(claimed.error.message)
  if (!claimed.data?.length) return 'busy' as const

  await setDrawingQuantityState(supabase, current.data.drawing_pdf_id == null ? null : Number(current.data.drawing_pdf_id), 'running')
  return 'started' as const
}
