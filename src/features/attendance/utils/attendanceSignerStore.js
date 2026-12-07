import { ref } from 'vue'
import { supabase } from '@/lib/supabase'

export const SIGNER_ROLES = ['경유', '부서장']

// 표를 못 읽었을 때 쓰는 기본값
const FALLBACK_SIGNERS = [
  { role: '경유', department: '', name: '이지형', start_date: '2000-01-01' },
  { role: '경유', department: '', name: '최여화', start_date: '2026-12-01' },
  { role: '부서장', department: '', name: '조재덕', start_date: '2000-01-01' },
  { role: '부서장', department: '용접부', name: '김동완', start_date: '2000-01-01' },
  { role: '부서장', department: 'CNC', name: '김동완', start_date: '2000-01-01' },
  { role: '부서장', department: 'CNC부', name: '김동완', start_date: '2000-01-01' },
]

export const attendanceSigners = ref(FALLBACK_SIGNERS)

const toKoreaDay = (value) => {
  if (!value) return ''
  const text = String(value)
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
  const date = new Date(text)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })
}

/** 역할·부서·날짜에 맞는 이름. 날짜가 없으면 오늘 기준 */
export function signerName(role, department, at) {
  const day = toKoreaDay(at) || toKoreaDay(new Date().toISOString())
  const dept = String(department ?? '').trim()
  const pick = (target) => attendanceSigners.value
    .filter((row) => row.role === role && row.department === target && row.start_date <= day)
    .sort((a, b) => b.start_date.localeCompare(a.start_date))[0]?.name ?? ''
  return (dept && pick(dept)) || pick('')
}

export async function loadAttendanceSigners() {
  const { data, error } = await supabase
    .from('attendance_signers')
    .select('id, role, department, name, start_date')
    .order('start_date', { ascending: false })
  if (error || !data?.length) return
  attendanceSigners.value = data
}

export async function addAttendanceSigner({ role, department, name, startDate }) {
  const { error } = await supabase.from('attendance_signers').insert({
    role,
    department: String(department ?? '').trim(),
    name: String(name ?? '').trim(),
    start_date: startDate,
  })
  if (error) throw error
  await loadAttendanceSigners()
}

export async function deleteAttendanceSigner(id) {
  const { error } = await supabase.from('attendance_signers').delete().eq('id', id)
  if (error) throw error
  await loadAttendanceSigners()
}
