import type { SupabaseClient } from 'npm:@supabase/supabase-js'
import { setDrawingQuantityState } from './finalizeRun.ts'
import { QUANTITY_MODEL, QUANTITY_REASONING_EFFORT } from './openaiResponses.ts'
import { retryRun } from './retryRun.ts'
import { ACTIVE_RUN_STATES, createRun } from './runStore.ts'

const text = (value: unknown) => String(value ?? '').trim()
const baseInitial = (value: unknown) => text(value).replace(/\s*\(\d+\)$/, '').replace(/\s+/g, '')
const isActive = (state: unknown) => (ACTIVE_RUN_STATES as readonly string[]).includes(String(state))

async function loadPlan(supabase: SupabaseClient, productListId: number) {
  const plan = await supabase
    .from('product_list')
    .select('id, test_date, company, place, area, initial')
    .eq('id', productListId)
    .maybeSingle()
  if (plan.error) throw new Error(plan.error.message)
  return plan.data
}

// 생산계획 줄과 같은 검수리스트 줄을 찾는다.
async function matchingQualityId(supabase: SupabaseClient, plan: Record<string, unknown>) {
  const rows = await supabase
    .from('quality_list')
    .select('id, area, initial')
    .eq('test_date', text(plan.test_date))
    .eq('company', text(plan.company))
    .eq('place', text(plan.place))
  if (rows.error) throw new Error(rows.error.message)
  const found = (rows.data ?? []).find(
    (row) => text(row.area) === text(plan.area) && baseInitial(row.initial) === baseInitial(plan.initial),
  )
  return found ? Number(found.id) : null
}

// 생산계획 줄에 올린 도면 PDF를 모두 다시 읽는다.
export async function recheckPlan(supabase: SupabaseClient, productListId: number) {
  const plan = await loadPlan(supabase, productListId)
  if (!plan) return { status: 'missing' as const }

  const drawings = await supabase
    .from('drawing_pdf')
    .select('id, name, nas_path')
    .eq('product_list_id', productListId)
    .ilike('name', '%.pdf')
  if (drawings.error) throw new Error(drawings.error.message)
  const pdfs = (drawings.data ?? []).filter((drawing) => text(drawing.nas_path))
  if (pdfs.length === 0) return { status: 'no_drawing' as const }

  const existing = await supabase
    .from('drawing_quantity_runs')
    .select('id, drawing_pdf_id, state, quality_list_id')
    .in('drawing_pdf_id', pdfs.map((drawing) => drawing.id))
  if (existing.error) throw new Error(existing.error.message)
  const runByDrawing = new Map((existing.data ?? []).map((run) => [Number(run.drawing_pdf_id), run]))
  const qualityId = await matchingQualityId(supabase, plan)

  const runIds: number[] = []
  const drawingIds: number[] = []
  for (const drawing of pdfs) {
    const run = runByDrawing.get(Number(drawing.id))
    if (run && isActive(run.state)) {
      drawingIds.push(Number(drawing.id))
      continue
    }
    if (run) {
      const target = run.quality_list_id ? Number(run.quality_list_id) : qualityId
      if ((await retryRun(supabase, Number(run.id), target)) !== 'started') continue
      runIds.push(Number(run.id))
      drawingIds.push(Number(drawing.id))
      continue
    }

    const runId = await createRun(supabase, {
      drawingPdfId: Number(drawing.id),
      productListId,
      sourcePath: text(drawing.nas_path),
      fileName: text(drawing.name),
      insertQuality: true,
      startAfter: new Date(),
      model: QUANTITY_MODEL,
      effort: QUANTITY_REASONING_EFFORT,
      testDate: text(plan.test_date),
      drawingNo: text(plan.initial),
      company: text(plan.company),
      place: text(plan.place),
      area: text(plan.area),
      qualityListId: qualityId,
    })
    await setDrawingQuantityState(supabase, Number(drawing.id), 'running')
    runIds.push(runId)
    drawingIds.push(Number(drawing.id))
  }

  if (drawingIds.length === 0) return { status: 'busy' as const }
  return { status: 'started' as const, runIds, drawingIds }
}

// 생산계획 줄의 실패한 수량파악을 완료로 바꾼다. 수량은 바꾸지 않는다.
export async function completePlan(supabase: SupabaseClient, productListId: number) {
  const runs = await supabase
    .from('drawing_quantity_runs')
    .select('id, state, drawing_pdf_id')
    .eq('product_list_id', productListId)
  if (runs.error) throw new Error(runs.error.message)
  const list = runs.data ?? []
  if (list.length === 0) return { status: 'no_run' as const }

  const targets = list.filter((run) => run.state === 'failed' || run.state === 'review')
  if (targets.length === 0) return { status: list.some((run) => isActive(run.state)) ? 'busy' as const : 'done' as const }

  const now = new Date().toISOString()
  const updated = await supabase
    .from('drawing_quantity_runs')
    .update({ state: 'done', error: null, result_message: '완료 처리', finished_at: now, updated_at: now })
    .in('id', targets.map((run) => run.id))
    .in('state', ['failed', 'review'])
  if (updated.error) throw new Error(updated.error.message)

  const drawingIds = targets.map((run) => run.drawing_pdf_id).filter((id) => id != null)
  if (drawingIds.length) {
    await supabase.from('drawing_pdf').update({ quantity_state: 'done', quantity_message: null }).in('id', drawingIds)
  }
  return { status: 'done' as const }
}
