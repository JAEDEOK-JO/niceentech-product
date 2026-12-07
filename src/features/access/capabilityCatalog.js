export const CAPABILITY = {
  rewardReviewDenied: 'reward_review_denied',
  weldingSchedule: 'welding_schedule',
  departmentDesk: 'department_desk',
  attendanceScope: 'attendance_scope',
}

export const ASSIGN_CAPABILITIES = [
  {
    key: CAPABILITY.rewardReviewDenied,
    label: '포상 제외',
    description: '포상 화면은 볼 수 있지만 포상 신청을 승인·반려할 수 없습니다.',
  },
  {
    key: CAPABILITY.weldingSchedule,
    label: '용접일정',
    description: '용접일정의 날짜와 검사자를 수정할 수 있습니다. super_admin·admin은 따로 넣지 않아도 됩니다.',
  },
  {
    key: CAPABILITY.departmentDesk,
    label: '부서 계정',
    description: '부서 공용 계정으로 씁니다. 상단 메뉴가 근태관리로 바뀌고 챗봇·보고서·회사리스트가 숨겨집니다.',
  },
]

export const ATTENDANCE_SCOPE_DESCRIPTION =
  '관리자 역할 계정이 선택한 부서의 근태 신청만 보고 부서장 승인할 수 있습니다. 근태요약·직원 목록 탭은 숨겨집니다.'

export const ATTENDANCE_SCOPE_DEPARTMENTS = ['용접부', 'CNC', '생산부', '나사부']
