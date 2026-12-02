import type { SupabaseClient } from 'npm:@supabase/supabase-js'
import { sumIncludedRecords } from './aggregateRecords.ts'
import { insertQualityList } from './insertQualityList.ts'
import { updateQualityGroup } from './mergedQuality.ts'
import { quantitiesFromDiameterCounts } from './quantityFields.ts'
import { completionMessage } from './resultMessage.ts'
import { updateRun, type QuantityRun } from './runStore.ts'

export async function setDrawingQuantityState(
  supabase: SupabaseClient,
  drawingPdfId: number | null,
  state: string | null,
  message: string | null = null,
) {
  if (!drawingPdfId) return
  await supabase
    .from('drawing_pdf')
    .update({ quantity_state: state, quantity_message: message })
    .eq('id', drawingPdfId)
}

async function countPlanPdfs(supabase: SupabaseClient, productListId: number) {
  const response = await supabase
    .from('drawing_pdf')
    .select('id', { count: 'exact', head: true })
    .eq('product_list_id', productListId)
    .ilike('name', '%.pdf')
  if (response.error) throw new Error(response.error.message)
  return response.count ?? 0
}

async function insertForPlan(supabase: SupabaseClient, run: QuantityRun, counts: Record<string, number>) {
  if (run.quality_list_id) {
    await updateRun(supabase, run.id, { counts })
    const updated = await updateQualityGroup(supabase, run.quality_list_id)
    if (updated) return run.quality_list_id
  }

  const plan = await supabase
    .from('product_list')
    .select('id, company, place, area, initial, test_date, company_info')
    .eq('id', run.product_list_id)
    .maybeSingle()
  if (plan.error || !plan.data) throw new Error('plan_missing')

  const pdfCount = await countPlanPdfs(supabase, Number(run.product_list_id))
  const initial = String(plan.data.initial ?? '')

  return await insertQualityList(
    supabase,
    {
      company: String(plan.data.company ?? '').trim(),
      place: String(plan.data.place ?? ''),
      area: String(plan.data.area ?? ''),
      initial: pdfCount > 1 ? `${initial.trim()} (${pdfCount})` : initial,
      testDate: String(plan.data.test_date ?? '').trim(),
      companyId: plan.data.company_info == null ? null : Number(plan.data.company_info),
    },
    quantitiesFromDiameterCounts(counts),
  )
}

export async function finalizeRun(supabase: SupabaseClient, run: QuantityRun) {
  const { counts, total } = sumIncludedRecords(run.records)
  const uncertainCount = run.records.filter((record) => record.status === 'uncertain').length
  const failedPages = run.pages.filter((page) => page.state === 'failed' || page.state === 'pending')
  const partialPages = run.pages.filter((page) => page.state === 'read' && !page.fully_read)
  const processedPages = run.pages.filter((page) => page.state === 'read' || page.state === 'excluded')

  let state: 'done' | 'review' | 'failed' = 'done'
  if (processedPages.length === 0) state = 'failed'
  else if (failedPages.length > 0 || partialPages.length > 0 || uncertainCount > 0) state = 'review'

  let qualityListId: number | null = run.quality_list_id ?? null
  let error: string | null = null
  if (state !== 'failed' && run.insert_quality && run.product_list_id) {
    try {
      qualityListId = await insertForPlan(supabase, run, counts)
    } catch (insertError) {
      error = insertError instanceof Error ? insertError.message : 'insert_failed'
      state = 'failed'
    }
  }

  const finishedAt = new Date().toISOString()
  const message = completionMessage({
    state,
    pages: run.pages,
    records: run.records,
    error: error ?? run.error,
  })
  await updateRun(supabase, run.id, {
    state,
    counts,
    confirmed_total: total,
    uncertain_count: uncertainCount,
    quality_list_id: qualityListId,
    error: error ?? run.error,
    pages: run.pages,
    records: run.records,
    finished_at: finishedAt,
    result_message: message,
  })

  await setDrawingQuantityState(supabase, run.drawing_pdf_id, state, state === 'failed' ? message : null)
  return state
}
