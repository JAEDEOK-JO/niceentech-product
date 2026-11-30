import { PROFILE_ROLES } from '@/constants/profileOptions'

export const normalizeWorkMan = (value) => String(value ?? '').replaceAll(' ', '').trim()

export const normalizeDepartment = (value) => String(value ?? '').replaceAll(' ', '').trim()

export const normalizeRole = (value) => String(value ?? '').replaceAll(' ', '').trim()

export const isSuperAdmin = (value) => normalizeRole(value).toLowerCase() === PROFILE_ROLES.superAdmin

// 슈퍼 관리자: admin, super_admin만 접근 가능한 페이지 (관리자도 못 보는 페이지)
export const isRootAdmin = (value) => {
  const normalized = normalizeRole(value)
  if (!normalized) return false
  return normalized.toLowerCase() === PROFILE_ROLES.rootAdmin || isSuperAdmin(normalized)
}

// 일반 관리자: 관리자 + admin 둘 다 통과
export const isAdminRole = (value) => {
  const normalized = normalizeRole(value)
  if (!normalized) return false
  return normalized === normalizeRole(PROFILE_ROLES.admin) || isRootAdmin(normalized)
}

// 공정 전체 제어 권한: 관리자 + 작업반장
// 어드민 대시보드 접근은 isAdminRole(관리자만)로 별도 체크
export const isProductionAdmin = (value) => {
  const normalized = normalizeRole(value)
  if (!normalized) return false
  return isAdminRole(normalized) || normalized === normalizeRole(PROFILE_ROLES.foreman)
}

export const isForemanWorkMan = (value) => {
  const normalized = normalizeWorkMan(value)
  if (!normalized) return false
  return normalized === normalizeWorkMan(PROFILE_ROLES.foreman)
}

export const isWorkerRole = (value) => normalizeRole(value) === normalizeRole(PROFILE_ROLES.worker)

// spmt, spmt_admin 은 SPMT 전용 계정이라 나이스엔테크에 들어오지 못한다. DB is_active_member() 와 같은 기준이다.
export const isSpmtOnlyRole = (value) => {
  const normalized = normalizeRole(value)
  return normalized === PROFILE_ROLES.spmt || normalized === PROFILE_ROLES.spmtAdmin
}

export const SPMT_ONLY_LOGIN_MESSAGE = '나이스엔테크를 사용할 수 없는 계정입니다.'

export const isDesignDepartment = (value) => {
  const normalized = normalizeDepartment(value)
  if (!normalized) return false
  return normalized.includes(normalizeDepartment('설계'))
}
