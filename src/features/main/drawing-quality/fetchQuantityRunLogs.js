import { supabase } from '@/lib/supabase'

const VISIBLE_STATES = ['done', 'review', 'failed', 'held', 'pending', 'surveying', 'reading', 'zooming']

export function productionTestDate(iso) {
  const matched = String(iso ?? '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!matched) return ''
  return `${matched[1]}년 ${matched[2]}월 ${matched[3]}일`
}

export function quantityLogStatus(state) {
  if (state === 'held') return '대기'
  if (state === 'failed') return '실패'
  if (state === 'done' || state === 'review') return '완료'
  return '파악중'
}

export async function fetchQuantityRunLogs(testDate) {
  const date = String(testDate ?? '').trim()
  if (!date) return []
  const { data, error } = await supabase
    .from('drawing_quantity_runs')
    .select('id, drawing_pdf_id, product_list_id, drawing_no, company, place, area, state, result_message, finished_at, created_at, pages, records')
    .eq('test_date', date)
    .in('state', VISIBLE_STATES)
    .order('finished_at', { ascending: false, nullsFirst: false })
  if (error) throw error
  const runs = data ?? []
  const corrections = await fetchCorrections(runs.map((run) => run.id))
  return runs.map((run) => ({ ...run, issues: runIssues(run, corrections), pages: undefined, records: undefined }))
}

async function fetchCorrections(runIds) {
  const map = new Map()
  if (runIds.length === 0) return map
  const { data, error } = await supabase
    .from('drawing_quantity_corrections')
    .select('run_id, record_key, answer, created_at')
    .in('run_id', runIds)
    .order('created_at', { ascending: true })
  if (error) return map
  for (const row of data ?? []) map.set(`${row.run_id}:${row.record_key}`, row.answer)
  return map
}

const diameterLabel = (value) => (/^\d+$/.test(String(value ?? '')) ? `${value}A` : '')

function recordLabel(record) {
  const part = record.pipe_part && record.pipe_part !== '단일' ? record.pipe_part : record.location
  const where = [`${record.pdf_page}장`, record.pipe_no ? `${record.pipe_no}번` : '', diameterLabel(record.body_diameter), part]
    .filter(Boolean)
    .join(' ')
  const why = record.reason || record.check_note
  return why ? `${where}, ${why}` : where
}

// 읽지 못한 장과, AI가 확정하지 못했거나 사람이 정답을 넣은 파이프
function runIssues(run, corrections) {
  const pages = (Array.isArray(run.pages) ? run.pages : [])
    .filter((page) => page.state === 'failed' || page.state === 'pending')
    .map((page) => ({ key: `page-${page.pdf_page}`, text: `${page.pdf_page}장 읽기 실패${page.unread_reason ? `, ${page.unread_reason}` : ''}`, editable: false }))
  const records = (Array.isArray(run.records) ? run.records : [])
    .map((record) => ({ record, answer: corrections.get(`${run.id}:${record.key}`) ?? '' }))
    .filter(({ record, answer }) => record.status === 'uncertain' || answer)
    .map(({ record, answer }) => ({ key: record.key, text: recordLabel(record), editable: true, answer }))
  return [...pages, ...records]
}

async function readErrorMessage(error) {
  try {
    return (await error?.context?.json?.())?.message ?? ''
  } catch {
    return ''
  }
}

// 앱을 오래 켜 두면 로그인 토큰이 만료돼 401이 난다. 세션을 새로 받아 한 번 더 보낸다.
export async function invokeDrawingQuality(body) {
  await supabase.auth.getSession()
  let result = await supabase.functions.invoke('register-drawing-quality', { body })
  if (result.error?.context?.status === 401) {
    await supabase.auth.refreshSession()
    result = await supabase.functions.invoke('register-drawing-quality', { body })
  }
  const message = result.data?.message || (result.error ? await readErrorMessage(result.error) : '')
  return { data: result.data, error: result.error, message }
}

export async function correctQuantityRecord({ runId, recordKey, answer }) {
  const { data, message } = await invokeDrawingQuality({ action: 'correct', runId, recordKey, answer })
  if (data?.ok) return { ok: true, rule: data.rule ?? '' }
  return { ok: false, message: message || '정답 입력 실패' }
}

export const canRetryQuantityRun = (state) => ['failed', 'review', 'done'].includes(state)

async function invokeQuantity(body, fallback) {
  const { data, message } = await invokeDrawingQuality(body)
  if (data?.ok) return { ok: true, drawingIds: data.drawingIds ?? [] }
  return { ok: false, message: message || fallback, drawingIds: [] }
}

export const isActiveQuantityRun = (state) => ['pending', 'surveying', 'reading', 'zooming'].includes(state)

export const cancelQuantityRun = (runId) => invokeQuantity({ action: 'cancel', runId }, '취소 실패')

export const retryQuantityRun = (runId) => invokeQuantity({ action: 'retry', runId }, '재확인 실패')

export const completeQualityQuantity = (qualityListId) =>
  invokeQuantity({ action: 'complete', qualityListId }, '완료처리 실패')

export const recheckQualityQuantity = (qualityListId) =>
  invokeQuantity({ action: 'recheck', qualityListId }, '재확인 실패')
