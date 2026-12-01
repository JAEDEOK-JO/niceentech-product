import type { SupabaseClient } from 'npm:@supabase/supabase-js'
import { guardSql } from './sqlGuard.ts'

const TEST_DAY = `to_date(test_date,'YYYY"년" MM"월" DD"일"')`
const SHIPPED_AT = `greatest(coalesce(worker_t_time_final,''),coalesce(worker_nasa_time_final,''),coalesce(worker_main_time_final,''),coalesce(worker_welding_time_final,''))`

type Month = { year: number; month: number }

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function shift({ year, month }: Month, delta: number): Month {
  const index = year * 12 + (month - 1) + delta
  return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}

function firstDay({ year, month }: Month) {
  return `${year}-${pad(month)}-01`
}

function monthSql(target: Month) {
  const from = firstDay(target)
  const before = firstDay(shift(target, 1))
  const recentFrom = firstDay(shift(target, -5))
  const label = `${target.year}년 ${pad(target.month)}월`
  const next = shift(target, 1)
  const nextLabel = `${next.year}년 ${pad(next.month)}월`
  const shipPrefix = `${String(target.year).slice(2)}.${pad(target.month)}.`

  return {
    sales_by_week: `select week_index, coalesce(sales_amount,0) as sales, coalesce(sales_amount_head,0) as head_sales, coalesce(sales_amount_screw,0) as screw_sales, coalesce(sales_amount_supipe,0) as sts_su_sales from sales_weekly_entries where target_month = date '${from}' order by week_index`,
    sales_recent_months: `select to_char(target_month,'YYYY-MM') as month, coalesce(sum(sales_amount),0) as sales from sales_weekly_entries where target_month >= date '${recentFrom}' and target_month < date '${before}' group by 1 order by 1`,
    plan_by_week: `select ceil(extract(day from ${TEST_DAY}) / 7.0) as week_index, string_agg(distinct test_date, ', ') as test_dates, count(*) as zones, coalesce(sum(head),0) as head, coalesce(sum(hole),0) as hole, coalesce(sum(groove),0) as groove, coalesce(sum(head) filter (where shipment is true),0) as shipped_head, coalesce(sum(head) filter (where shipment is not true),0) as unshipped_head from product_list where test_date like '${label}%' and hold is not true group by 1 order by 1`,
    plan_recent_months: `select left(test_date, 9) as month, coalesce(sum(head),0) as head from product_list where ${TEST_DAY} >= date '${recentFrom}' and ${TEST_DAY} < date '${before}' and hold is not true group by 1 order by 1`,
    shipped_by_week: `select ceil(substring(${SHIPPED_AT}, 7, 2)::int / 7.0) as week_index, count(*) as zones, coalesce(sum(head),0) as head, coalesce(sum(hole),0) as hole, coalesce(sum(groove),0) as groove from product_list where shipment is true and ${SHIPPED_AT} like '${shipPrefix}%' group by 1 order by 1`,
    schedule_by_week: `select ceil(extract(day from shipment_date) / 7.0) as week_index, count(*) as schedules, count(distinct concat(company, '/', place)) as sites from shipment_schedule where shipment_date >= date '${from}' and shipment_date < date '${before}' group by 1 order by 1`,
    next_month_plan: `select '${nextLabel}' as month, count(*) as zones, coalesce(sum(head),0) as head from product_list where test_date like '${nextLabel}%' and hold is not true`,
  }
}

async function select(supabase: SupabaseClient, sql: string) {
  const { data, error } = await supabase.rpc('chatbot_select', { p_sql: guardSql(sql) })
  if (error) throw error
  return Array.isArray(data) ? data : []
}

export async function salesMonthData(supabase: SupabaseClient, target: Month, today: string) {
  const entries = await Promise.all(
    Object.entries(monthSql(target)).map(async ([name, sql]) => [name, await select(supabase, sql)] as const),
  )
  const thisMonth = today.slice(0, 7) === firstDay(target).slice(0, 7)
  const day = Number(today.slice(8, 10))
  return {
    month: `${target.year}년 ${target.month}월`,
    month_status: thisMonth ? `진행 중 (${day}일까지, ${Math.min(5, Math.ceil(day / 7))}주차)` : today < firstDay(target) ? '시작 전' : '마감',
    meaning: {
      week_index: '1~7일 1주차, 8~14일 2주차, 15~21일 3주차, 22~28일 4주차, 29일부터 5주차',
      sales_by_week: '보고서 주간 실적에 입력된 주차별 매출. 지난 주차인데 0이고 그 주 출하가 있으면 아직 입력 안 됐을 수 있다.',
      plan_by_week: '그 달 검수일 기준 생산계획 물량. shipped_head 는 그중 출하된 헤드.',
      shipped_by_week: '그 주에 출하 처리한 헤드. 검수일과 상관없다.',
      schedule_by_week: '출하일정에 잡힌 출하 횟수와 현장 수',
    },
    ...Object.fromEntries(entries),
  }
}
