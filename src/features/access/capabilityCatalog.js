export const CAPABILITY = {
  rewardReviewDenied: 'reward_review_denied',
  weldingSchedule: 'welding_schedule',
  departmentDesk: 'department_desk',
  attendanceScope: 'attendance_scope',
}

export const ASSIGN_CAPABILITIES = [
  { key: CAPABILITY.rewardReviewDenied, label: '포상 제외' },
  { key: CAPABILITY.weldingSchedule, label: '용접일정' },
  { key: CAPABILITY.departmentDesk, label: '부서 계정' },
]

export const ATTENDANCE_SCOPE_DEPARTMENTS = ['용접부', 'CNC', '생산부', '나사부']
