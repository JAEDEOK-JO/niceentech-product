import type { SupabaseClient } from 'npm:@supabase/supabase-js'
import { normalizeRecord, type PipeRecord } from './aggregateRecords.ts'
import { finalizeRun } from './finalizeRun.ts'
import { requestJson } from './openaiResponses.ts'
import { PIPE_RULES } from './quantityRules.ts'
import { DIAMETER_VALUES } from './quantitySchemas.ts'
import type { QuantityRun } from './runStore.ts'
import { loadQuantityRules } from './taskRunner.ts'

const FINISHED_STATES = ['done', 'review', 'failed']

const text = { type: 'string' }
const strictObject = (properties: Record<string, unknown>) => ({
  type: 'object',
  additionalProperties: false,
  properties,
  required: Object.keys(properties),
})

const correctionSchema = strictObject({
  record: strictObject({
    body_diameter: { type: 'string', enum: [...DIAMETER_VALUES] },
    has_hole: { type: 'string', enum: ['yes', 'no', 'unknown'] },
    total_length: text,
    hole_dimension: text,
    ea_text: text,
    set_text: text,
    multiplier: { type: 'integer' },
    multiplier_basis: text,
    status: { type: 'string', enum: ['included', 'excluded', 'uncertain'] },
    reason: text,
  }),
  rule: text,
})

function correctionPrompt(record: PipeRecord, answer: string, rules: string[]) {
  const { key: _key, source: _source, region: _region, check_note: note, ...recordForPrompt } = record
  return `배관 제작 도면의 파이프 하나를 AI가 판독했지만 확정하지 못했다. 사람이 도면을 직접 보고 정답을 알려 주었다.

[AI가 판독한 기록]
${JSON.stringify(recordForPrompt)}
${note ? `확인 메모: ${note}` : ''}

[사람이 확인한 정답]
${answer}

해야 할 일
1. record: 사람의 정답을 반영해 이 파이프의 기록을 고친다. 사람의 정답이 AI 판독보다 우선이다. 정답으로 확정되면 status는 included 또는 excluded이고, 정답만으로도 확정할 수 없을 때만 uncertain이다. 정답에 없는 값은 AI 기록을 그대로 쓴다. reason에는 사람 확인 내용을 짧게 적는다.
2. rule: AI가 왜 확정하지 못했거나 틀렸는지 생각하고, 다른 도면에서도 같은 실수를 막을 수 있는 판독 규칙 한 문장을 쓴다. 이 도면에만 해당하는 번호·길이·위치는 넣지 않는다. 글씨가 흐리거나 겹친 것처럼 규칙으로 막을 수 없는 경우, 또는 아래 기존 규칙에 이미 같은 내용이 있으면 빈 문자열로 둔다.

[기본 판독 규칙]
${PIPE_RULES}

[기존에 배운 판독 규칙]
${rules.length ? rules.map((rule) => `- ${rule}`).join('\n') : '없음'}

JSON 객체 하나만 반환한다.`
}

export async function correctRecord(
  supabase: SupabaseClient,
  input: { runId: number; recordKey: string; answer: string; user: { id: string; name: string | null } | null },
) {
  const loaded = await supabase.from('drawing_quantity_runs').select('*').eq('id', input.runId).maybeSingle()
  if (loaded.error) throw new Error(loaded.error.message)
  const run = loaded.data as QuantityRun | null
  if (!run) return { status: 'missing' as const }
  if (!FINISHED_STATES.includes(String(run.state))) return { status: 'busy' as const }

  const records = (run.records ?? []) as PipeRecord[]
  const index = records.findIndex((record) => record.key === input.recordKey)
  if (index < 0) return { status: 'missing' as const }
  const original = records[index]

  const rules = await loadQuantityRules(supabase)
  const result = await requestJson({
    prompt: correctionPrompt(original, input.answer, rules),
    schemaName: 'drawing_record_correction',
    schema: correctionSchema,
  })

  const corrected = normalizeRecord(
    { ...original, ...(result.record as Record<string, unknown>) },
    original.pdf_page,
    original.key,
    original.source,
  )
  corrected.region = original.region
  corrected.check_note = `사람 확인: ${input.answer}`
  const nextRecords = records.map((record, recordIndex) => (recordIndex === index ? corrected : record))

  await finalizeRun(supabase, { ...run, records: nextRecords })

  const rule = String(result.rule ?? '').trim()
  const source = [run.drawing_no ? `도번 ${run.drawing_no}` : '', `${original.pdf_page}장`, original.pipe_no ? `${original.pipe_no}번` : '']
    .filter(Boolean)
    .join(' ')
  if (rule) {
    await supabase.from('drawing_quantity_rules').insert({
      rule,
      created_by: input.user?.id ?? null,
      created_by_name: 'AI',
      source: `${source} · ${input.answer}`,
    })
  }

  await supabase.from('drawing_quantity_corrections').insert({
    run_id: run.id,
    record_key: original.key,
    answer: input.answer,
    learned_rule: rule || null,
    created_by: input.user?.id ?? null,
    created_by_name: input.user?.name ?? null,
  })

  return { status: 'done' as const, rule, recordStatus: corrected.status }
}
