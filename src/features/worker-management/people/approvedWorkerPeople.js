import { supabase } from '@/lib/supabase'
import { PROFILE_ROLES } from '@/constants/profileOptions'
import { normalizeWorkerDepartment } from '@/features/worker/workerDepartmentOptions'

const DETAIL_COLUMNS = 'nationality,hire_date,is_full_time,home_leave_start,home_leave_end'

function personDepartment(row) {
  return normalizeWorkerDepartment(row.assigned_department || row.department) || String(row.assigned_department || row.department || '').trim()
}

export function mapApprovedWorkerPerson(row) {
  const department = personDepartment(row)
  return {
    id: String(row.id),
    name: String(row.name ?? '').trim(),
    department,
    assignedDepartment: department,
    remainingAnnualLeaveCount: 0,
    ...personDetails(row),
  }
}

// 뉴 직원목록의 구분·국적·입사일·귀국휴가
export function personDetails(row) {
  const day = (value) => (value ? String(value).slice(0, 10) : null)
  return {
    isFullTime: row?.is_full_time !== false,
    nationality: String(row?.nationality ?? '').trim(),
    hireDate: day(row?.hire_date),
    homeLeaveStart: day(row?.home_leave_start),
    homeLeaveEnd: day(row?.home_leave_end),
  }
}

export async function fetchPersonDetails(id) {
  if (!id) return personDetails(null)
  const { data } = await supabase
    .from('profiles')
    .select(DETAIL_COLUMNS)
    .eq('id', id)
    .maybeSingle()
  return personDetails(data)
}

export async function fetchApprovedWorkerPeople() {
  const { data, error } = await supabase
    .from('profiles')
    .select(`id,name,department,assigned_department,activate,${DETAIL_COLUMNS}`)
    .eq('role', PROFILE_ROLES.worker)
    .order('name')

  if (error) throw error
  return (data ?? [])
    .filter((row) => row.activate !== false && String(row.name ?? '').trim())
    .map(mapApprovedWorkerPerson)
}
