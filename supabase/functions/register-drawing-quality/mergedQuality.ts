import type { SupabaseClient } from 'npm:@supabase/supabase-js'
import { COUNT_FIELDS, emptyQuantities, quantitiesFromDiameterCounts, type DrawingQuantities } from './quantityFields.ts'
import { updateQualityQuantities } from './insertQualityList.ts'

export type QualityMember = Record<string, unknown> & { id: number }

async function findMerge(supabase: SupabaseClient, qualityListId: number) {
  const columns = 'keeper_id, rows, created_at'
  const [asKeeper, asMember] = await Promise.all([
    supabase.from('quality_merge_backups').select(columns).eq('keeper_id', qualityListId),
    supabase.from('quality_merge_backups').select(columns).contains('rows', [{ id: qualityListId }]),
  ])
  if (asKeeper.error || asMember.error) return null

  const backups = [...(asKeeper.data ?? []), ...(asMember.data ?? [])]
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
  for (const backup of backups) {
    const keeperId = Number(backup.keeper_id)
    const keeper = await supabase.from('quality_list').select('id').eq('id', keeperId).maybeSingle()
    if (keeper.error || !keeper.data) continue
    const rows = (Array.isArray(backup.rows) ? backup.rows : [])
      .map((row: Record<string, unknown>) => ({ ...row, id: Number(row.id) }))
      .filter((row: QualityMember) => row.id > 0) as QualityMember[]
    return { keeperId, rows }
  }
  return null
}

// 검수리스트 한 줄이 어떤 항목들로 이루어졌는지 찾는다. 합친 줄이면 합치기 전 항목들이다.
export async function qualityGroup(supabase: SupabaseClient, qualityListId: number) {
  const merge = await findMerge(supabase, qualityListId)
  if (merge) return { targetId: merge.keeperId, members: merge.rows }

  const row = await supabase.from('quality_list').select('*').eq('id', qualityListId).maybeSingle()
  if (row.error || !row.data) return null
  return { targetId: qualityListId, members: [{ ...row.data, id: qualityListId } as QualityMember] }
}

function addQuantities(total: DrawingQuantities, part: Partial<Record<string, unknown>>) {
  for (const field of COUNT_FIELDS) total[field] += Number(part[field] ?? 0) || 0
}

// 항목마다 AI 결과를 모두 더하고, AI 결과가 없는 항목은 원래 값을 더해 검수리스트 줄에 저장한다.
export async function updateQualityGroup(supabase: SupabaseClient, qualityListId: number) {
  const group = await qualityGroup(supabase, qualityListId)
  if (!group) return null

  const ids = group.members.map((member) => member.id)
  const runs = await supabase
    .from('drawing_quantity_runs')
    .select('quality_list_id, counts')
    .in('quality_list_id', ids)
    .not('counts', 'is', null)
  if (runs.error) throw new Error(runs.error.message)

  const byMember = new Map<number, Record<string, number>[]>()
  for (const run of runs.data ?? []) {
    const id = Number(run.quality_list_id)
    byMember.set(id, [...(byMember.get(id) ?? []), run.counts as Record<string, number>])
  }

  const total = emptyQuantities()
  for (const member of group.members) {
    const counts = byMember.get(member.id)
    if (counts?.length) counts.forEach((item) => addQuantities(total, quantitiesFromDiameterCounts(item)))
    else addQuantities(total, member)
  }

  await updateQualityQuantities(supabase, group.targetId, total)
  return group.targetId
}
