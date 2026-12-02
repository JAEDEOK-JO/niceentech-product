import type { SupabaseClient } from 'npm:@supabase/supabase-js'
import { qualityGroup } from './mergedQuality.ts'
import { matchingPlans } from './recheckQuality.ts'
import { ACTIVE_RUN_STATES } from './runStore.ts'

const COMPLETE_MESSAGE = '완료 처리'

// 사람이 확인을 끝낸 검수리스트 줄의 수량파악을 완료로 바꾼다. 수량은 바꾸지 않는다.
export async function completeQuality(supabase: SupabaseClient, qualityListId: number) {
  const group = await qualityGroup(supabase, qualityListId)
  if (!group) return { status: 'missing' as const }

  const memberIds = group.members.map((member) => member.id)
  const plans = await matchingPlans(supabase, group.members)
  const planIds = [...plans.keys()]

  const [byQuality, byPlan] = await Promise.all([
    supabase.from('drawing_quantity_runs').select('id, state, drawing_pdf_id').in('quality_list_id', memberIds),
    planIds.length
      ? supabase.from('drawing_quantity_runs').select('id, state, drawing_pdf_id').in('product_list_id', planIds)
      : Promise.resolve({ data: [], error: null }),
  ])
  if (byQuality.error) throw new Error(byQuality.error.message)
  if (byPlan.error) throw new Error(byPlan.error.message)

  const runs = new Map<number, { id: number; state: string; drawing_pdf_id: number | null }>()
  for (const run of [...(byQuality.data ?? []), ...(byPlan.data ?? [])]) runs.set(Number(run.id), run)
  if (runs.size === 0) return { status: 'no_run' as const }

  const targets = [...runs.values()].filter((run) => run.state === 'failed' || run.state === 'review')
  if (targets.length === 0) {
    const active = [...runs.values()].some((run) => (ACTIVE_RUN_STATES as readonly string[]).includes(run.state))
    return { status: active ? 'busy' as const : 'done' as const }
  }

  const now = new Date().toISOString()
  const updated = await supabase
    .from('drawing_quantity_runs')
    .update({ state: 'done', error: null, result_message: COMPLETE_MESSAGE, finished_at: now, updated_at: now })
    .in('id', targets.map((run) => run.id))
    .in('state', ['failed', 'review'])
  if (updated.error) throw new Error(updated.error.message)

  const drawingIds = targets.map((run) => run.drawing_pdf_id).filter((id): id is number => id != null)
  if (drawingIds.length) {
    await supabase.from('drawing_pdf').update({ quantity_state: 'done', quantity_message: null }).in('id', drawingIds)
  }
  return { status: 'done' as const }
}
