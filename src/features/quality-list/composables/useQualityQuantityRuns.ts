import { onUnmounted, ref, watch } from 'vue'
import { supabase } from '@/lib/supabase'
import { completeQualityQuantity, recheckQualityQuantity } from '@/features/main/drawing-quality/fetchQuantityRunLogs'
import { watchDrawingQuantityState } from '@/features/main/drawing-quality/drawingQualityWatch'

type QuantityRun = {
  id: number
  quality_list_id: number
  drawing_pdf_id: number | null
  state: string
  pages: { state?: string }[] | null
}

const CHUNK_SIZE = 100
const ACTIVE_STATES = ['pending', 'surveying', 'reading', 'zooming']

function hasFailure(run: QuantityRun) {
  if (run.state === 'failed') return true
  if (run.state !== 'review') return false
  return (run.pages ?? []).some((page) => page.state === 'failed' || page.state === 'pending')
}

function chunks(ids: number[]) {
  const list: number[][] = []
  for (let index = 0; index < ids.length; index += CHUNK_SIZE) list.push(ids.slice(index, index + CHUNK_SIZE))
  return list
}

// 합친 줄은 합치기 전 항목 id까지 묶는다.
async function fetchGroups(qualityIds: number[]) {
  const groups = new Map<number, number[]>(qualityIds.map((id) => [id, [id]]))
  for (const chunk of chunks(qualityIds)) {
    const { data, error } = await supabase
      .from('quality_merge_backups')
      .select('keeper_id, rows, created_at')
      .in('keeper_id', chunk)
      .order('created_at', { ascending: true })
    if (error) continue
    for (const backup of data ?? []) {
      const rows = Array.isArray(backup.rows) ? backup.rows : []
      const ids = rows.map((row: { id?: number }) => Number(row?.id)).filter((id: number) => id > 0)
      const keeperId = Number(backup.keeper_id)
      groups.set(keeperId, [...new Set([...(groups.get(keeperId) ?? []), ...ids])])
    }
  }
  return groups
}

async function fetchRuns(qualityIds: number[]) {
  const runs = new Map<number, QuantityRun>()
  for (const chunk of chunks(qualityIds)) {
    const { data, error } = await supabase
      .from('drawing_quantity_runs')
      .select('id, quality_list_id, drawing_pdf_id, state, pages')
      .in('quality_list_id', chunk)
      .order('id', { ascending: true })
    if (error) continue
    for (const row of (data ?? []) as QuantityRun[]) runs.set(Number(row.quality_list_id), row)
  }
  return runs
}

export function useQualityQuantityRuns(options: { getIds: () => number[]; onFinished: () => void }) {
  const groups = ref(new Map<number, number[]>())
  const runs = ref(new Map<number, QuantityRun>())
  const retrying = ref<Record<number, boolean>>({})

  async function load() {
    const ids = options.getIds().filter((id) => id > 0)
    if (ids.length === 0) {
      groups.value = new Map()
      runs.value = new Map()
      return
    }
    const nextGroups = await fetchGroups(ids)
    const memberIds = [...new Set([...nextGroups.values()].flat())]
    runs.value = await fetchRuns(memberIds)
    groups.value = nextGroups
  }

  watch(() => options.getIds().join(','), () => void load(), { immediate: true })

  // 파악 중인 줄이 있으면 30초마다 상태를 다시 읽는다.
  const POLL_MS = 30_000
  const timer = window.setInterval(() => {
    const running = [...runs.value.values()].some((run) => ACTIVE_STATES.includes(run.state))
    if (!running) return
    void load().then(() => {
      const stillRunning = [...runs.value.values()].some((run) => ACTIVE_STATES.includes(run.state))
      if (!stillRunning) options.onFinished()
    })
  }, POLL_MS)
  onUnmounted(() => window.clearInterval(timer))

  const runsFor = (qualityId: number) =>
    (groups.value.get(qualityId) ?? [qualityId])
      .map((id) => runs.value.get(id))
      .filter((run): run is QuantityRun => Boolean(run))

  const isRunning = (qualityId: number) =>
    Boolean(retrying.value[qualityId]) || runsFor(qualityId).some((run) => ACTIVE_STATES.includes(run.state))
  const isFailed = (qualityId: number) => runsFor(qualityId).some(hasFailure)

  async function retry(qualityId: number) {
    retrying.value = { ...retrying.value, [qualityId]: true }
    const result = await recheckQualityQuantity(qualityId)
    if (!result.ok) {
      retrying.value = { ...retrying.value, [qualityId]: false }
      return result
    }

    void load()
    void Promise.all(result.drawingIds.map((id: number) => watchDrawingQuantityState(id))).then(() => {
      retrying.value = { ...retrying.value, [qualityId]: false }
      void load()
      options.onFinished()
    })
    return result
  }

  async function complete(qualityId: number) {
    const result = await completeQualityQuantity(qualityId)
    if (result.ok) {
      await load()
      options.onFinished()
    }
    return result
  }

  return { isFailed, isRunning, retry, complete }
}
