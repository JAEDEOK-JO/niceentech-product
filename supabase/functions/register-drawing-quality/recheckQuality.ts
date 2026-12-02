import type { SupabaseClient } from 'npm:@supabase/supabase-js'
import { setDrawingQuantityState } from './finalizeRun.ts'
import { qualityGroup, type QualityMember } from './mergedQuality.ts'
import { QUANTITY_MODEL, QUANTITY_REASONING_EFFORT } from './openaiResponses.ts'
import { retryRun } from './retryRun.ts'
import { ACTIVE_RUN_STATES, createRun } from './runStore.ts'

type Plan = { id: number; company: string; place: string; area: string; initial: string; test_date: string }

const text = (value: unknown) => String(value ?? '').trim()
const baseInitial = (value: unknown) => text(value).replace(/\s*\(\d+\)$/, '').replace(/\s+/g, '')

function sameRow(member: QualityMember, plan: Plan) {
  return (
    text(member.test_date) === text(plan.test_date) &&
    text(member.company) === text(plan.company) &&
    text(member.place) === text(plan.place) &&
    text(member.area) === text(plan.area) &&
    baseInitial(member.initial) === baseInitial(plan.initial)
  )
}

export async function matchingPlans(supabase: SupabaseClient, members: QualityMember[]) {
  const found = new Map<number, { plan: Plan; memberId: number }>()
  for (const member of members) {
    const response = await supabase
      .from('product_list')
      .select('id, company, place, area, initial, test_date')
      .eq('test_date', text(member.test_date))
      .eq('company', text(member.company))
      .eq('place', text(member.place))
    if (response.error) throw new Error(response.error.message)
    for (const plan of (response.data ?? []) as Plan[]) {
      if (sameRow(member, plan) && !found.has(plan.id)) found.set(plan.id, { plan, memberId: member.id })
    }
  }
  return found
}

// 검수리스트 한 줄의 도면 PDF를 모두 AI로 다시 읽는다.
export async function recheckQuality(supabase: SupabaseClient, qualityListId: number) {
  const group = await qualityGroup(supabase, qualityListId)
  if (!group) return { status: 'missing' as const }

  const plans = await matchingPlans(supabase, group.members)
  if (plans.size === 0) return { status: 'no_drawing' as const }

  const drawings = await supabase
    .from('drawing_pdf')
    .select('id, name, nas_path, product_list_id')
    .in('product_list_id', [...plans.keys()])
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
  const memberIds = group.members.map((member) => member.id)

  const otherIds = [...new Set((existing.data ?? [])
    .map((run) => Number(run.quality_list_id ?? 0))
    .filter((id) => id > 0 && !memberIds.includes(id)))]
  const owned = new Set<number>()
  if (otherIds.length) {
    const rows = await supabase.from('quality_list').select('id').in('id', otherIds)
    if (rows.error) throw new Error(rows.error.message)
    for (const row of rows.data ?? []) owned.add(Number(row.id))
  }

  const runIds: number[] = []
  const drawingIds: number[] = []
  for (const drawing of pdfs) {
    const { plan, memberId } = plans.get(Number(drawing.product_list_id))!
    const run = runByDrawing.get(Number(drawing.id))
    const linked = run?.quality_list_id ? Number(run.quality_list_id) : null
    if (linked && owned.has(linked)) continue
    const target = linked && memberIds.includes(linked) ? linked : memberId

    if (run) {
      if ((ACTIVE_RUN_STATES as readonly string[]).includes(String(run.state))) {
        drawingIds.push(Number(drawing.id))
        continue
      }
      const retried = await retryRun(supabase, Number(run.id), target)
      if (retried !== 'started') continue
      runIds.push(Number(run.id))
      drawingIds.push(Number(drawing.id))
      continue
    }

    const runId = await createRun(supabase, {
      drawingPdfId: Number(drawing.id),
      productListId: plan.id,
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
      qualityListId: target,
    })
    await setDrawingQuantityState(supabase, Number(drawing.id), 'running')
    runIds.push(runId)
    drawingIds.push(Number(drawing.id))
  }

  if (drawingIds.length === 0) return { status: 'busy' as const }
  return { status: 'started' as const, runIds, drawingIds }
}
