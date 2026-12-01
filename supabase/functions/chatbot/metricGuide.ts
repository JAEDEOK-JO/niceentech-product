const DRAWING_DAY = `date(drawing_date at time zone 'Asia/Seoul')`
const TEST_DAY = `to_date(test_date,'YYYY"년" MM"월" DD"일"')`
const TEST_MONDAY = `date(date_trunc('week', ${TEST_DAY}))`

export const DEPLOY_RULE =
  '배포 원칙은 검수일 전주 월요일부터 수요일까지 배포 체크하는 것이다. 24일이 검수일이면 16일부터 18일까지다. 원칙을 지킨 비중은 전주 월, 전주 화, 전주 수 비중의 합이다.'

export function weekdayDeploySql(from: string, before: string) {
  return `select extract(isodow from (drawing_date at time zone 'Asia/Seoul')) as weekday, count(distinct ${DRAWING_DAY}) as days, coalesce(sum(head),0) as total_head, round(coalesce(sum(head),0) / count(distinct ${DRAWING_DAY})) as avg_head from product_list where ${DRAWING_DAY} >= date '${from}' and ${DRAWING_DAY} < date '${before}' group by 1 order by 1`
}

export function deployTimingSql(year: string, through: string) {
  const offset = (days: number) => `${DRAWING_DAY} = ${TEST_MONDAY} - ${days}`
  return `select case when drawing_date is null then '9 미체크' when ${DRAWING_DAY} >= ${TEST_DAY} then '8 검수일 이후' when ${DRAWING_DAY} < ${TEST_MONDAY} - 7 then '0 전주 월요일 전' when ${offset(7)} then '1 전주 월' when ${offset(6)} then '2 전주 화' when ${offset(5)} then '3 전주 수' when ${offset(4)} then '4 전주 목' when ${DRAWING_DAY} < ${TEST_MONDAY} then '5 전주 금토일' else '6 검수 전날' end as bucket, coalesce(sum(head),0) as head, round(100.0 * coalesce(sum(head),0) / nullif(sum(coalesce(sum(head),0)) over (), 0), 1) as pct from product_list where test_date like '${year}년%' and ${TEST_DAY} <= date '${through}' group by 1 order by 1`
}

export function monthlyHeadSql(year: string) {
  return `select to_char(${TEST_DAY},'MM') as month, coalesce(sum(head),0) as head from product_list where test_date like '${year}년%' and hold is not true group by 1 order by 1`
}

export function metricGuide(today: string) {
  const year = today.slice(0, 4)
  return `업무 기준
- 설계부 도면 배포 헤드수는 product_list 의 head 합이다. 배포일은 업체명 칸을 눌러 배포 체크한 시각인 drawing_date 의 한국 날짜다. 보류와 작업 유형은 나누지 않는다.
- 요일별 평균은 합계를 배포 기록이 있는 날짜 수로 나눈다. 오늘은 뺀다. 요일 번호는 1이 월요일, 7이 일요일이다.
  ${weekdayDeploySql(`${year}-01-01`, today)}
- ${DEPLOY_RULE} 배포 시점별 비중은 head 합 기준이고 검수일이 오늘까지인 것만 본다.
  ${deployTimingSql(year, today)}
- 월별 생산계획 헤드수는 test_date 의 달로 묶고 hold 가 참인 것은 뺀다.
  ${monthlyHeadSql(year)}
- 위 조회문은 예시다. 질문의 기간에 맞게 날짜와 연도를 바꾼다. 이 예시를 쓸 때 test_date 는 look_values 없이 쓴다.`
}
