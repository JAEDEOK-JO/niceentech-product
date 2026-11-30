export const PROFILE_ROLES = {
  superAdmin: 'super_admin',
  rootAdmin: 'admin',
  admin: '관리자',
  foreman: '작업반장',
  user: '일반',
  worker: '작업자',
  vendor: '외주',
  spmt: 'spmt',
  spmtAdmin: 'spmt_admin',
}

export const PROFILE_ROLE_OPTIONS = Object.values(PROFILE_ROLES).filter(
  (role) => role !== PROFILE_ROLES.superAdmin && role !== PROFILE_ROLES.worker,
)

export const PROFILE_WORK_MAN_OPTIONS = [
  '없음',
  '관리자',
  '작업반장',
  '전체',
  '마킹1',
  '마킹2',
  '레이저1',
  '레이저2',
  '무용접',
  '무용접반',
  '나사',
  '티&면치',
  '메인',
  '용접',
  '용접반',
  '진민택',
  '민뚜라',
  '석산',
  '조경천',
]

export const PROFILE_DEPARTMENT_OPTIONS = ['설계부', '영업부', '관리부', '공무부', '품질관리부', '생산부']

export const PROFILE_POSITION_OPTIONS = ['사원', '주임', '대리', '과장', '차장', '부장']
