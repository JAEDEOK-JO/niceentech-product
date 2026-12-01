import type { SupabaseClient } from 'npm:@supabase/supabase-js'
import { findNotes, markNotesUsed, ruleNotes, type ChatbotNote } from './notes.ts'
import { resolveConversation, saveConversation } from './conversation.ts'
import { koreanReasoning } from './koreanReasoning.ts'
import { respond, type ResponseItem } from './openai.ts'
import { analystInstructions, contextMessage, MAX_TOOL_ROUNDS, seoulToday } from './schemaPrompt.ts'
import { runTool, toolLabel, TOOLS } from './tools.ts'

const FAILURE = '조회에 실패했습니다.'
// 이 시간이 지나면 더 조회하지 않고 지금까지 본 자료로 답하게 한다.
const TIME_BUDGET_MS = 90_000
const TOOL_OUTPUT_LIMIT = 12_000

function stopped(signal?: AbortSignal) {
  return Boolean(signal?.aborted)
}

function stopError() {
  return new DOMException('stopped', 'AbortError')
}

function clip(value: string, max: number) {
  const text = String(value ?? '').trim()
  if (text.length <= max) return text
  return text.slice(0, max)
}

function relayReasoning(onReasoning?: (delta: string) => void) {
  let hasText = false
  let gap = false
  return {
    delta(text: string) {
      if (!onReasoning || !text) return
      if (gap && hasText) onReasoning('\n\n')
      gap = false
      hasText = true
      onReasoning(text)
    },
    gap() {
      gap = true
    },
  }
}

async function recentMessages(supabase: SupabaseClient, userId: string, conversationId: string) {
  const { data, error } = await supabase
    .from('chatbot_messages')
    .select('role, content')
    .eq('user_id', userId)
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .limit(8)

  if (error) throw error
  return (data ?? []).reverse()
}

async function relatedNotes(
  supabase: SupabaseClient,
  question: string,
  history: { role: string; content: string }[],
) {
  const recentQuestions = history
    .filter((message) => message.role === 'user')
    .slice(-2)
    .map((message) => message.content)
  try {
    const notes = await findNotes(supabase, [question, ...recentQuestions])
    if (notes.length) markNotesUsed(supabase, notes).catch((error) => console.error('chatbot note mark failed', error))
    return notes
  } catch (error) {
    console.error('chatbot notes failed', error)
    return [] as ChatbotNote[]
  }
}

async function analyze(
  supabase: SupabaseClient,
  userId: string,
  question: string,
  history: { role: string; content: string }[],
  onReasoning?: (delta: string) => void,
  signal?: AbortSignal,
) {
  const korean = koreanReasoning(relayReasoning(onReasoning), signal)
  const today = seoulToday()
  const [rules, related] = await Promise.all([
    ruleNotes(supabase).catch((error) => {
      console.error('chatbot rules failed', error)
      return [] as ChatbotNote[]
    }),
    relatedNotes(supabase, question, history),
  ])

  const input: ResponseItem[] = [
    { role: 'developer', content: contextMessage(today, rules, related) },
    ...history.map((message) => ({
      role: message.role === 'user' ? 'user' : 'assistant',
      content: clip(message.content, 1500),
    })),
    { role: 'user', content: question },
  ]
  const instructions = analystInstructions()
  const started = Date.now()

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round += 1) {
    if (stopped(signal)) throw stopError()
    const final = round === MAX_TOOL_ROUNDS || Date.now() - started > TIME_BUDGET_MS
    const result = await respond(instructions, input, TOOLS, { final, signal, onReasoning: korean.delta })
    if (stopped(signal)) throw stopError()

    const calls = result.output.filter((item) => item.type === 'function_call')
    if (final || !calls.length) {
      const reasoning = await korean.flush()
      return { text: clip(result.text, 3900) || FAILURE, reasoning: clip(reasoning, 8000) }
    }

    input.push(...result.output)
    for (const call of calls) korean.delta(`\n\n**${toolLabel(String(call.name), call.arguments)}**\n\n`)
    const outputs = await Promise.all(
      calls.map(async (call) => ({
        type: 'function_call_output',
        call_id: call.call_id,
        output: clip(
          await runTool(String(call.name), call.arguments, { supabase, userId, question, today }),
          TOOL_OUTPUT_LIMIT,
        ),
      })),
    )
    input.push(...outputs)
  }

  return { text: FAILURE, reasoning: clip(await korean.flush(), 8000) }
}

async function saveMessages(
  supabase: SupabaseClient,
  userId: string,
  conversationId: string,
  question: string,
  answer: string,
  reasoning: string,
  durationMs: number,
) {
  await saveConversation(supabase, userId, conversationId, question)
  const { error } = await supabase.from('chatbot_messages').insert([
    { user_id: userId, conversation_id: conversationId, role: 'user', content: clip(question, 500) },
    {
      user_id: userId,
      conversation_id: conversationId,
      role: 'assistant',
      content: clip(answer, 3900),
      reasoning: reasoning || null,
      duration_ms: durationMs,
    },
  ])
  if (error) throw error
}

export async function answerQuestion(
  supabase: SupabaseClient,
  userId: string,
  question: string,
  requestedConversationId: string,
  onReasoning?: (delta: string) => void,
  signal?: AbortSignal,
) {
  const started = Date.now()
  const conversationId = await resolveConversation(supabase, userId, requestedConversationId)
  const history = await recentMessages(supabase, userId, conversationId)
  let text = FAILURE
  let reasoning = ''

  try {
    const result = await analyze(supabase, userId, question, history, onReasoning, signal)
    if (stopped(signal)) return
    text = result.text || FAILURE
    reasoning = result.reasoning || ''
  } catch (error) {
    if (stopped(signal)) return
    console.error('chatbot answer failed', error)
  }

  if (stopped(signal)) return
  await saveMessages(supabase, userId, conversationId, question, text, reasoning, Date.now() - started)
}
