import type { SupabaseClient } from 'npm:@supabase/supabase-js'
import { bigrams, matchScore } from './noteMatch.ts'
import { screenLabel } from './screenGuide.ts'

export type ChatbotNote = {
  id: number
  kind: string
  topic: string
  note: string
  keywords: string[]
  hit_count: number
}

const NOTE_LIMIT = 8
const RULE_LIMIT = 60
const MIN_SCORE = 1

function clip(value: string, max: number) {
  return String(value ?? '').trim().slice(0, max)
}

function topicTerms(topic: string) {
  const table = topic.split('.')[0]
  return [screenLabel(table), topic.includes('.') ? '' : topic].filter(Boolean)
}

function cleanKeywords(values: unknown) {
  if (!Array.isArray(values)) return []
  const seen = new Set<string>()
  const words: string[] = []
  for (const value of values) {
    const word = clip(String(value ?? ''), 30)
    if (!word || seen.has(word)) continue
    seen.add(word)
    words.push(word)
    if (words.length >= 12) break
  }
  return words
}

export async function findNotes(supabase: SupabaseClient, texts: string[]) {
  const { data, error } = await supabase
    .from('chatbot_notes')
    .select('id, kind, topic, note, keywords, hit_count')
    .neq('kind', 'rule')
    .order('updated_at', { ascending: false })
    .limit(500)
  if (error) throw error

  const query = bigrams(texts)
  return ((data ?? []) as ChatbotNote[])
    .map((note) => ({ note, score: matchScore(query, [...topicTerms(note.topic), ...(note.keywords ?? [])]) }))
    .filter(({ score }) => score >= MIN_SCORE)
    .sort((left, right) => right.score - left.score || right.note.hit_count - left.note.hit_count)
    .slice(0, NOTE_LIMIT)
    .map(({ note }) => note)
}

export async function markNotesUsed(supabase: SupabaseClient, notes: ChatbotNote[]) {
  const now = new Date().toISOString()
  await Promise.all(
    notes.map((note) =>
      supabase
        .from('chatbot_notes')
        .update({ hit_count: (note.hit_count ?? 0) + 1, last_used_at: now })
        .eq('id', note.id),
    ),
  )
}

export async function saveValueNote(supabase: SupabaseClient, look: string, lines: string[], question: string) {
  if (!lines.length) return
  const topic = clip(look, 120)
  const [table, column] = topic.split('.')
  const note = clip(`저장 값 예: ${lines.slice(0, 5).join(' / ')}`, 600)
  const keywords = cleanKeywords([screenLabel(table), column])
  const now = new Date().toISOString()

  const { data, error } = await supabase
    .from('chatbot_notes')
    .select('id')
    .eq('kind', 'value')
    .eq('topic', topic)
    .maybeSingle()
  if (error) throw error

  if (data?.id) {
    const { error: updateError } = await supabase
      .from('chatbot_notes')
      .update({ note, keywords, updated_at: now })
      .eq('id', data.id)
    if (updateError) throw updateError
    return
  }

  const { error: insertError } = await supabase
    .from('chatbot_notes')
    .insert({ kind: 'value', topic, note, keywords, source_question: clip(question, 500) })
  if (insertError && insertError.code !== '23505') throw insertError
}

// 사용자가 가르친 업무 기준. 질문과 상관없이 늘 함께 넘긴다.
export async function ruleNotes(supabase: SupabaseClient) {
  const { data, error } = await supabase
    .from('chatbot_notes')
    .select('id, kind, topic, note, keywords, hit_count')
    .eq('kind', 'rule')
    .order('updated_at', { ascending: false })
    .limit(RULE_LIMIT)
  if (error) throw error
  return (data ?? []) as ChatbotNote[]
}

export async function saveRule(
  supabase: SupabaseClient,
  input: { topic: string; note: string; keywords: unknown[]; question: string; userId: string },
) {
  const topic = clip(input.topic, 120)
  const note = clip(input.note, 600)
  if (!topic || !note) return null
  const row = {
    note,
    keywords: cleanKeywords(input.keywords),
    source_question: clip(input.question, 500),
    created_by: input.userId,
    updated_at: new Date().toISOString(),
  }

  const { data, error } = await supabase
    .from('chatbot_notes')
    .select('id')
    .eq('kind', 'rule')
    .eq('topic', topic)
    .maybeSingle()
  if (error) throw error

  const saved = data?.id
    ? await supabase.from('chatbot_notes').update(row).eq('id', data.id)
    : await supabase.from('chatbot_notes').insert({ kind: 'rule', topic, ...row })
  if (saved.error) throw saved.error
  return { topic, note }
}
