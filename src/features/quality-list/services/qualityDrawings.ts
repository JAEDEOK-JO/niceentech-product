import { supabase } from '@/lib/supabase'
import type { QualityListRow } from '../types/quality'

export type QualityDrawing = { id: number; name: string; viewUrl: string; group: string }

type Member = { test_date: string; company: string; place: string; area: string; initial: string }
type Plan = Member & { id: number }

const text = (value: unknown) => String(value ?? '').trim()
const baseInitial = (value: unknown) => text(value).replace(/\s*\(\d+\)$/, '').replace(/\s+/g, '')

async function qualityMembers(item: QualityListRow): Promise<Member[]> {
  const own = {
    test_date: item.testDate,
    company: item.company,
    place: item.place,
    area: item.area,
    initial: item.initial,
  }
  const { data, error } = await supabase
    .from('quality_merge_backups')
    .select('rows, created_at')
    .eq('keeper_id', item.id)
    .order('created_at', { ascending: false })
    .limit(1)
  const rows = !error && Array.isArray(data?.[0]?.rows) ? (data[0].rows as Member[]) : []
  return rows.length > 0 ? rows : [own]
}

// 검수리스트 줄과 같은 생산계획(검수일, 회사, 현장, 구역, 도번)에 올린 도면을 찾는다.
export async function fetchQualityDrawings(item: QualityListRow): Promise<QualityDrawing[]> {
  const members = await qualityMembers(item)
  const plans = new Map<number, Plan>()

  for (const member of members) {
    const { data, error } = await supabase
      .from('product_list')
      .select('id, test_date, company, place, area, initial')
      .eq('test_date', text(member.test_date))
      .eq('company', text(member.company))
      .eq('place', text(member.place))
    if (error) throw error
    for (const plan of (data ?? []) as Plan[]) {
      if (text(plan.area) === text(member.area) && baseInitial(plan.initial) === baseInitial(member.initial)) {
        plans.set(plan.id, plan)
      }
    }
  }
  if (plans.size === 0) return []

  const { data, error } = await supabase
    .from('drawing_pdf')
    .select('id, name, url, storage_url, product_list_id, created_at')
    .in('product_list_id', [...plans.keys()])
    .order('created_at', { ascending: true })
  if (error) throw error

  return (data ?? [])
    .map((row) => {
      const plan = plans.get(Number(row.product_list_id))
      return {
        id: Number(row.id),
        name: text(row.name) || `도면-${row.id}`,
        viewUrl: text(row.storage_url ?? row.url),
        group: plans.size > 1 && plan ? `${text(plan.initial)} ${text(plan.area)}`.trim() : '',
      }
    })
    .filter((drawing) => drawing.viewUrl)
}
