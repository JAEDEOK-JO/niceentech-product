import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js'
import { advanceRun } from './advanceRun.ts'
import { cancelRun } from './cancelRun.ts'
import { completeQuality } from './completeQuality.ts'
import { completePlan, recheckPlan } from './planQuantity.ts'
import { correctRecord } from './correctRecord.ts'
import { isActiveMember, isWebhook, requestUser } from './requestAuth.ts'
import { recheckQuality } from './recheckQuality.ts'
import { retryRun } from './retryRun.ts'
import { listDueRunIds } from './runStore.ts'
import { CHECK_DELAY_MS, startDrawingRun, startEvaluationRun } from './startRun.ts'

declare const EdgeRuntime: {
  waitUntil: (promise: Promise<unknown>) => void
}

const jsonHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, x-client-info, apikey, x-drawing-quality-secret',
  'Content-Type': 'application/json',
}

const jsonResponse = (payload: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(payload), { status, headers: jsonHeaders })

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function advanceDueRuns(supabase: SupabaseClient) {
  const runIds = await listDueRunIds(supabase)
  for (const runId of runIds) await advanceRun(supabase, runId)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: jsonHeaders })
  if (req.method !== 'POST') return jsonResponse({ ok: false, message: '검수리스트 등록 실패' }, 405)

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (!supabaseUrl || !serviceRoleKey) return jsonResponse({ ok: false, message: '검수리스트 등록 실패' }, 500)

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return jsonResponse({ ok: false, message: '검수리스트 등록 실패' }, 400)
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey)
  const webhook = await isWebhook(supabase, req)
  const action = String(body.action ?? 'start')

  try {
    if (action === 'tick') {
      if (!webhook) return jsonResponse({ ok: false }, 401)
      EdgeRuntime.waitUntil(advanceDueRuns(supabase))
      return jsonResponse({ ok: true })
    }

    if (action === 'evaluate') {
      if (!webhook) return jsonResponse({ ok: false }, 401)
      const sourcePath = String(body.sourcePath ?? '').trim()
      if (!sourcePath) return jsonResponse({ ok: false }, 400)
      const runId = await startEvaluationRun(supabase, sourcePath, String(body.fileName ?? 'drawing.pdf'))
      EdgeRuntime.waitUntil(advanceRun(supabase, runId))
      return jsonResponse({ ok: true, runId })
    }

    if (!webhook && !(await isActiveMember(supabase, req))) {
      return jsonResponse({ ok: false, message: '로그인 확인 실패, 다시 시도' }, 401)
    }

    if (action === 'retry') {
      const runId = Number(body.runId ?? 0)
      if (!runId) return jsonResponse({ ok: false, message: '다시 실행 실패' }, 400)
      const retried = await retryRun(supabase, runId)
      if (retried === 'missing') return jsonResponse({ ok: false, message: '기록 없음' }, 404)
      if (retried === 'busy') return jsonResponse({ ok: false, message: '이미 실행 중' }, 409)
      EdgeRuntime.waitUntil(advanceRun(supabase, runId))
      return jsonResponse({ ok: true, started: true })
    }

    if (action === 'recheckPlan') {
      const productListId = Number(body.productListId ?? 0)
      if (!productListId) return jsonResponse({ ok: false, message: '재확인 실패' }, 400)
      const rechecked = await recheckPlan(supabase, productListId)
      if (rechecked.status === 'missing') return jsonResponse({ ok: false, message: '생산계획 없음' }, 404)
      if (rechecked.status === 'no_drawing') return jsonResponse({ ok: false, message: '도면 PDF 없음' }, 404)
      if (rechecked.status === 'busy') return jsonResponse({ ok: false, message: '이미 실행 중' }, 409)
      EdgeRuntime.waitUntil((async () => {
        for (const runId of rechecked.runIds) await advanceRun(supabase, runId)
      })())
      return jsonResponse({ ok: true, drawingIds: rechecked.drawingIds })
    }

    if (action === 'completePlan') {
      const productListId = Number(body.productListId ?? 0)
      if (!productListId) return jsonResponse({ ok: false, message: '완료처리 실패' }, 400)
      const completed = await completePlan(supabase, productListId)
      if (completed.status === 'no_run') return jsonResponse({ ok: false, message: '수량파악 기록 없음' }, 404)
      if (completed.status === 'busy') return jsonResponse({ ok: false, message: '파악 중에는 완료처리할 수 없음' }, 409)
      return jsonResponse({ ok: true })
    }

    if (action === 'complete') {
      const qualityListId = Number(body.qualityListId ?? 0)
      if (!qualityListId) return jsonResponse({ ok: false, message: '완료처리 실패' }, 400)
      const completed = await completeQuality(supabase, qualityListId)
      if (completed.status === 'missing') return jsonResponse({ ok: false, message: '기록 없음' }, 404)
      if (completed.status === 'no_run') return jsonResponse({ ok: false, message: '수량파악 기록 없음' }, 404)
      if (completed.status === 'busy') return jsonResponse({ ok: false, message: '파악 중에는 완료처리할 수 없음' }, 409)
      return jsonResponse({ ok: true })
    }

    if (action === 'cancel') {
      const runId = Number(body.runId ?? 0)
      if (!runId) return jsonResponse({ ok: false, message: '취소 실패' }, 400)
      const canceled = await cancelRun(supabase, runId)
      if (canceled === 'missing') return jsonResponse({ ok: false, message: '기록 없음' }, 404)
      if (canceled === 'locked') return jsonResponse({ ok: false, message: '잠시 후 다시 취소' }, 409)
      if (canceled === 'finished') return jsonResponse({ ok: false, message: '이미 끝남' }, 409)
      return jsonResponse({ ok: true })
    }

    if (action === 'correct') {
      const runId = Number(body.runId ?? 0)
      const recordKey = String(body.recordKey ?? '').trim()
      const answer = String(body.answer ?? '').trim().slice(0, 500)
      if (!runId || !recordKey || !answer) return jsonResponse({ ok: false, message: '정답 입력 실패' }, 400)
      const corrected = await correctRecord(supabase, { runId, recordKey, answer, user: await requestUser(supabase, req) })
      if (corrected.status === 'missing') return jsonResponse({ ok: false, message: '기록 없음' }, 404)
      if (corrected.status === 'busy') return jsonResponse({ ok: false, message: '파악 중에는 입력할 수 없음' }, 409)
      return jsonResponse({ ok: true, rule: corrected.rule, recordStatus: corrected.recordStatus })
    }

    if (action === 'recheck') {
      const qualityListId = Number(body.qualityListId ?? 0)
      if (!qualityListId) return jsonResponse({ ok: false, message: '재확인 실패' }, 400)
      const rechecked = await recheckQuality(supabase, qualityListId)
      if (rechecked.status === 'missing') return jsonResponse({ ok: false, message: '기록 없음' }, 404)
      if (rechecked.status === 'no_drawing') return jsonResponse({ ok: false, message: '도면 PDF 없음' }, 404)
      if (rechecked.status === 'busy') return jsonResponse({ ok: false, message: '이미 실행 중' }, 409)
      EdgeRuntime.waitUntil((async () => {
        for (const runId of rechecked.runIds) await advanceRun(supabase, runId)
      })())
      return jsonResponse({ ok: true, drawingIds: rechecked.drawingIds })
    }

    const productListId = Number(body.productListId ?? 0)
    const drawingFileId = Number(body.drawingFileId ?? 0)
    if (!productListId || !drawingFileId) return jsonResponse({ ok: false, message: '검수리스트 등록 실패' }, 400)

    const started = await startDrawingRun(supabase, productListId, drawingFileId)
    if (started.status === 'missing') return jsonResponse({ ok: false, message: '검수리스트 등록 실패' }, 404)
    if (started.status === 'skipped') return jsonResponse({ ok: true, skipped: true })
    if (started.status === 'held') return jsonResponse({ ok: true, held: true })
    if (started.status === 'started') {
      EdgeRuntime.waitUntil(delay(CHECK_DELAY_MS + 500).then(() => advanceRun(supabase, started.runId)))
    }
    return jsonResponse({ ok: true, accepted: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'unknown'
    console.error('register-drawing-quality', detail)
    return jsonResponse({ ok: false, message: '검수리스트 등록 실패' }, 500)
  }
})
