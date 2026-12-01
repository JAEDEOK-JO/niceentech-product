import type { SupabaseClient } from 'npm:@supabase/supabase-js'
import { saveRule, saveValueNote } from './notes.ts'
import { fitRows } from './resultRows.ts'
import { salesMonthData } from './salesReport.ts'
import { sampleLines, sampleSql } from './sampleColumnValues.ts'
import { guardSql } from './sqlGuard.ts'

export const TOOLS = [
  {
    type: 'function',
    name: 'run_sql',
    description: 'SELECT 조회문 하나를 실행한다. 결과는 최대 40줄이다. 여러 번 불러도 된다.',
    strict: true,
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        purpose: { type: 'string', description: '이 조회로 확인하려는 것. 한국어 한 줄.' },
        sql: { type: 'string' },
      },
      required: ['purpose', 'sql'],
    },
  },
  {
    type: 'function',
    name: 'look_values',
    description: '글자로 저장된 항목의 실제 저장 값 예시를 본다. 형식을 모르는 날짜나 구분 값을 조건에 쓰기 전에 부른다.',
    strict: true,
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        column: { type: 'string', description: '자료.항목 형식. 예: product_list.test_date' },
      },
      required: ['column'],
    },
  },
  {
    type: 'function',
    name: 'monthly_sales_data',
    description: '한 달의 매출 보고에 필요한 자료를 한 번에 가져온다. 주차별 매출, 주차별 생산계획과 출하 헤드, 출하일정, 최근 6개월 매출과 생산계획, 다음 달 생산계획.',
    strict: true,
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        year: { type: 'integer' },
        month: { type: 'integer' },
      },
      required: ['year', 'month'],
    },
  },
  {
    type: 'function',
    name: 'save_rule',
    description: '사용자가 챗봇에게 업무 기준을 가르칠 때만 부른다. 예: 앞으로 ~로 봐, ~는 ~야 기억해, 방금 답이 틀렸고 ~가 맞아. 같은 topic 이 있으면 새 내용으로 바뀐다.',
    strict: true,
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        topic: { type: 'string', description: '짧은 한국어 이름. 예: 월 목표 매출' },
        note: { type: 'string', description: '앞으로 답할 때 따를 기준. 사용자가 말한 내용을 빠짐없이 한두 문장으로.' },
        keywords: { type: 'array', items: { type: 'string' }, description: '이 기준이 필요한 질문에 나올 한국어 낱말' },
      },
      required: ['topic', 'note', 'keywords'],
    },
  },
]

type ToolContext = {
  supabase: SupabaseClient
  userId: string
  question: string
  today: string
}

function parseArgs(raw: unknown) {
  try {
    return JSON.parse(String(raw ?? '{}')) as Record<string, unknown>
  } catch {
    return {}
  }
}

function errorText(error: unknown) {
  return String((error as { message?: unknown })?.message ?? error ?? '알 수 없음').slice(0, 300)
}

async function select(supabase: SupabaseClient, sql: string) {
  const { data, error } = await supabase.rpc('chatbot_select', { p_sql: guardSql(sql) })
  if (error) throw error
  return data
}

export function toolLabel(name: string, rawArgs: unknown) {
  const args = parseArgs(rawArgs)
  if (name === 'run_sql') return String(args.purpose ?? '').trim() || '조회'
  if (name === 'look_values') return `저장 값 확인: ${String(args.column ?? '')}`
  if (name === 'monthly_sales_data') return `${args.year}년 ${args.month}월 매출 자료 조회`
  if (name === 'save_rule') return `기준 저장: ${String(args.topic ?? '')}`
  return name
}

export async function runTool(name: string, rawArgs: unknown, context: ToolContext) {
  const args = parseArgs(rawArgs)
  try {
    if (name === 'run_sql') {
      const sql = String(args.sql ?? '').trim()
      const result = fitRows(await select(context.supabase, sql))
      return result.partial ? `결과가 40줄을 넘어 일부만 왔다. 합계가 필요하면 group by 로 줄인다.\n${result.json}` : result.json
    }

    if (name === 'look_values') {
      const column = String(args.column ?? '').trim()
      const peek = sampleSql(column)
      if (!peek) return '알 수 없는 항목이다.'
      const lines = sampleLines(await select(context.supabase, peek))
      await saveValueNote(context.supabase, column, lines, context.question).catch((error) =>
        console.error('chatbot value note failed', error),
      )
      return lines.length ? lines.join('\n') : '(값 없음)'
    }

    if (name === 'monthly_sales_data') {
      const year = Number(args.year)
      const month = Number(args.month)
      if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return '연도와 달을 확인한다.'
      return JSON.stringify(await salesMonthData(context.supabase, { year, month }, context.today))
    }

    if (name === 'save_rule') {
      const saved = await saveRule(context.supabase, {
        topic: String(args.topic ?? ''),
        note: String(args.note ?? ''),
        keywords: Array.isArray(args.keywords) ? args.keywords : [],
        question: context.question,
        userId: context.userId,
      })
      return saved ? `저장했다: [${saved.topic}] ${saved.note}` : '저장하지 못했다. topic 과 note 를 확인한다.'
    }

    return '없는 도구다.'
  } catch (error) {
    console.error('chatbot tool failed', name, error)
    return `실패: ${errorText(error)}`
  }
}
