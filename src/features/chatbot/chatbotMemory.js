import { supabase } from '@/lib/supabase'

export const MEMORY_KINDS = [
  { key: 'rule', label: '가르친 기준' },
  { key: 'learned', label: '학습' },
  { key: 'value', label: '저장 값' },
]

export async function fetchChatbotMemory() {
  const { data, error } = await supabase
    .from('chatbot_notes')
    .select('id, kind, topic, note, keywords, source_question, hit_count, last_used_at, created_at, updated_at')
    .order('updated_at', { ascending: false })
    .limit(500)
  if (error) throw error
  return data ?? []
}

export function parseKeywords(text) {
  return [...new Set(String(text ?? '').split(',').map((word) => word.trim()).filter(Boolean))].slice(0, 12)
}

// 추가는 가르친 기준만 만든다. 권한은 DB 정책이 super_admin 으로 막는다.
export async function saveChatbotMemory({ id, topic, note, keywords }, userId) {
  const row = {
    topic: String(topic ?? '').trim(),
    note: String(note ?? '').trim(),
    keywords: parseKeywords(keywords),
    updated_at: new Date().toISOString(),
  }
  const query = id
    ? supabase.from('chatbot_notes').update(row).eq('id', id)
    : supabase.from('chatbot_notes').insert({ ...row, kind: 'rule', created_by: userId || null })
  const { data, error } = await query
    .select('id, kind, topic, note, keywords, source_question, hit_count, last_used_at, created_at, updated_at')
    .single()
  if (error) throw error
  return data
}

export async function deleteChatbotMemory(id) {
  const { error } = await supabase.from('chatbot_notes').delete().eq('id', id)
  if (error) throw error
}
