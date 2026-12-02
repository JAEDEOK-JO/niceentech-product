import { reactive } from 'vue'
import { supabase } from '@/lib/supabase'

const CHUNK_SIZE = 100
const ACTIVE_STATES = ['pending', 'surveying', 'reading', 'zooming']

// 생산계획 id별 수량파악 결과: done(완료) 또는 failed(실패)
export const drawingQuantityMarks = reactive(new Map())

function hasFailedPage(run) {
  return (Array.isArray(run.pages) ? run.pages : []).some((page) => page.state === 'failed' || page.state === 'pending')
}

function markFor(runs) {
  if (runs.some((run) => ACTIVE_STATES.includes(run.state))) return ''
  if (runs.some((run) => run.state === 'failed' || (run.state === 'review' && hasFailedPage(run)))) return 'failed'
  if (runs.some((run) => run.state === 'done' || run.state === 'review')) return 'done'
  return ''
}

export async function loadDrawingQuantityMarks(groups) {
  const ids = [...new Set((groups ?? []).flatMap((group) => (group?.rows ?? []).map((row) => Number(row?.id ?? 0))))]
    .filter((id) => id > 0)
  const byPlan = new Map()

  for (let index = 0; index < ids.length; index += CHUNK_SIZE) {
    const chunk = ids.slice(index, index + CHUNK_SIZE)
    const { data, error } = await supabase
      .from('drawing_quantity_runs')
      .select('product_list_id, state, pages')
      .in('product_list_id', chunk)
    if (error) return
    for (const run of data ?? []) {
      const id = Number(run.product_list_id)
      byPlan.set(id, [...(byPlan.get(id) ?? []), run])
    }
  }

  drawingQuantityMarks.clear()
  for (const [id, runs] of byPlan) {
    const mark = markFor(runs)
    if (mark) drawingQuantityMarks.set(id, mark)
  }
}
