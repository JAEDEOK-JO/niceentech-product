import { supabase } from '@/lib/supabase'
import { PROFILE_ROLES } from '@/constants/profileOptions'
import { attachWorkerLeave } from './workerAnnualLeave'
import { normalizeClockId } from './workerClockId'

async function ensureFreshSession() {
  const { data } = await supabase.auth.getSession()
  const expiresAt = data.session?.expires_at ?? 0
  if (!data.session || expiresAt * 1000 - Date.now() < 60_000) {
    await supabase.auth.refreshSession()
  }
}

function failed(error, fallback) {
  if (String(error?.message ?? '').includes('approval_forbidden')) {
    return { ok: false, message: '승인 권한이 없습니다.' }
  }
  return { ok: false, message: fallback }
}

const DETAIL_COLUMNS = 'nationality,hire_date,is_full_time,home_leave_start,home_leave_end'

// 국적·입사일·구분·귀국휴가
function detailFields(payload) {
  return {
    nationality: payload.nationality || null,
    hire_date: payload.hireDate || null,
    is_full_time: payload.isFullTime !== false,
    home_leave_start: payload.homeLeaveStart || null,
    home_leave_end: payload.homeLeaveEnd || null,
  }
}

export async function fetchWorkerSignups() {
  const { data, error } = await supabase
    .from('profiles')
    .select(`id,name,email,assigned_department,activate,created_at,employee_code,${DETAIL_COLUMNS}`)
    .eq('role', PROFILE_ROLES.worker)
    .order('created_at', { ascending: false })

  if (error) throw error
  return attachWorkerLeave(data ?? [])
}

const HIDDEN_ROLES = [PROFILE_ROLES.worker, PROFILE_ROLES.spmt, PROFILE_ROLES.spmtAdmin]

// 작업자 다음에 사무·관리 계정을 부서, 이름 순으로 붙인다
export async function fetchAllAccounts() {
  const [workers, others] = await Promise.all([
    fetchWorkerSignups(),
    supabase
      .from('profiles')
      .select(`id,name,email,department,activate,created_at,employee_code,role,${DETAIL_COLUMNS}`)
      .not('role', 'in', `(${HIDDEN_ROLES.map((role) => `"${role}"`).join(',')})`),
  ])
  if (others.error) throw others.error
  const sorted = (others.data ?? []).sort((left, right) =>
    String(left.department ?? '').localeCompare(String(right.department ?? ''), 'ko')
    || String(left.name ?? '').localeCompare(String(right.name ?? ''), 'ko'),
  )
  const staff = (await attachWorkerLeave(sorted)).map((row) => ({ ...row, isWorker: false }))
  const lastSignIns = await fetchLastSignIns()
  return [...workers.map((row) => ({ ...row, isWorker: true })), ...staff]
    .map((row) => ({ ...row, lastSignInAt: lastSignIns.get(row.id) ?? null }))
}

// 계정별 최근 로그인 (super_admin 전용 DB 함수). 못 읽으면 빈 값
async function fetchLastSignIns() {
  const { data, error } = await supabase.rpc('account_last_sign_ins')
  if (error) return new Map()
  return new Map((data ?? []).map((row) => [row.id, row.last_sign_in_at]))
}

const nameKey = (name) => String(name ?? '').replaceAll(' ', '').trim()

// 이름이 같은 계정 중 가장 최근에 로그인한 계정만 남기고 나머지를 고른다
export function staleDuplicateIds(rows) {
  const groups = new Map()
  for (const row of rows) {
    const key = nameKey(row.name)
    if (!key) continue
    groups.set(key, [...(groups.get(key) ?? []), row])
  }
  const ids = new Set()
  for (const group of groups.values()) {
    // 로그인 기록을 못 읽었으면 남길 계정을 정할 수 없으니 건너뛴다
    if (group.length < 2 || !group.some((row) => row.lastSignInAt)) continue
    const sorted = [...group].sort((left, right) =>
      String(right.lastSignInAt ?? '').localeCompare(String(left.lastSignInAt ?? '')))
    for (const row of sorted.slice(1)) ids.add(row.id)
  }
  return ids
}

export async function updateStaffAccount(id, payload) {
  const { name, assignedDepartment, employeeCode } = payload
  const { data, error } = await supabase
    .from('profiles')
    .update({ name, department: assignedDepartment || null, employee_code: normalizeClockId(employeeCode), ...detailFields(payload) })
    .eq('id', id)
    .neq('role', PROFILE_ROLES.worker)
    .select(`id,name,department,employee_code,${DETAIL_COLUMNS}`)

  if (error?.code === '23505') return { ok: false, message: '이미 있는 사번입니다.' }
  if (error || !data?.length) return { ok: false, message: '저장에 실패했습니다.' }
  return { ok: true, item: { ...data[0], assigned_department: data[0].department } }
}

export async function approveStaffAccount(id) {
  const { data, error } = await supabase
    .from('profiles')
    .update({ activate: true })
    .eq('id', id)
    .neq('role', PROFILE_ROLES.worker)
    .eq('activate', false)
    .select('id')
  if (error || !data?.length) return { ok: false, message: '승인에 실패했습니다.' }
  return { ok: true }
}

export async function approveWorkerSignup(id) {
  const { data, error } = await supabase
    .from('profiles')
    .update({ activate: true })
    .eq('id', id)
    .eq('role', PROFILE_ROLES.worker)
    .eq('activate', false)
    .select('id')

  if (error) return failed(error, '승인에 실패했습니다.')
  if (!data?.length) return { ok: false, message: '승인에 실패했습니다.' }
  return { ok: true }
}

export async function updateWorkerSignup(id, payload) {
  const { name, assignedDepartment, employeeCode } = payload
  const { data, error } = await supabase
    .from('profiles')
    .update({
      name,
      assigned_department: assignedDepartment || null,
      department: assignedDepartment || null,
      employee_code: normalizeClockId(employeeCode),
      ...detailFields(payload),
    })
    .eq('id', id)
    .eq('role', PROFILE_ROLES.worker)
    .select(`id,name,assigned_department,employee_code,${DETAIL_COLUMNS}`)

  if (error?.code === '23505') return { ok: false, message: '이미 있는 사번입니다.' }
  if (error || !data?.length) return { ok: false, message: '저장에 실패했습니다.' }
  return { ok: true, item: data[0] }
}

export async function deleteWorkerSignup(id) {
  await ensureFreshSession()
  const { data, error } = await supabase.functions.invoke('approve-worker', {
    body: { id, action: 'delete' },
  })

  if (error) {
    let detail = null
    try {
      detail = await error.context?.json?.()
    } catch {
      detail = null
    }
    const code = detail?.error || data?.error
    if (code === 'forbidden') return { ok: false, message: '삭제 권한이 없습니다.' }
    if (code === 'has_records') return { ok: false, message: '메신저, 공지, 공정 요청 기록이 있어 삭제할 수 없습니다.' }
    return { ok: false, message: '삭제에 실패했습니다.' }
  }

  if (data?.error) return { ok: false, message: '삭제에 실패했습니다.' }
  return { ok: true }
}
