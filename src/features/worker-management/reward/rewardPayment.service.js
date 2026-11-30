import { supabase } from '@/lib/supabase'

export function rewardMonthKey(year, month) {
  return `${year}-${String(month).padStart(2, '0')}-01`
}

export async function fetchRewardPayments({ year, month }) {
  const start = new Date(year, month - 1, 1)
  const end = new Date(year, month, 1)
  const [reports, payments] = await Promise.all([
    supabase
      .from('worker_reward_reports')
      .select('user_id,amount')
      .eq('status', '승인')
      .gte('created_at', start.toISOString())
      .lt('created_at', end.toISOString()),
    supabase
      .from('worker_reward_payments')
      .select('user_id,amount,paid_at')
      .eq('reward_month', rewardMonthKey(year, month)),
  ])
  if (reports.error) throw reports.error
  if (payments.error) throw payments.error

  const rows = new Map()
  const rowFor = (userId) => {
    if (!rows.has(userId)) rows.set(userId, { userId, count: 0, total: 0, paidAmount: null, paidAt: null })
    return rows.get(userId)
  }
  for (const report of reports.data ?? []) {
    const row = rowFor(report.user_id)
    row.count += 1
    row.total += Number(report.amount || 0)
  }
  for (const payment of payments.data ?? []) {
    const row = rowFor(payment.user_id)
    row.paidAmount = Number(payment.amount || 0)
    row.paidAt = payment.paid_at
  }

  const userIds = [...rows.keys()]
  const profiles = new Map()
  if (userIds.length > 0) {
    const { data, error } = await supabase.from('profiles').select('id,name,assigned_department').in('id', userIds)
    if (error) throw error
    for (const profile of data ?? []) profiles.set(profile.id, profile)
  }

  return [...rows.values()]
    .map((row) => ({
      ...row,
      name: profiles.get(row.userId)?.name || '',
      department: profiles.get(row.userId)?.assigned_department || '',
    }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'ko'))
}

export async function markRewardPaid(rows, { year, month }) {
  const paidAt = new Date().toISOString()
  const { data: auth } = await supabase.auth.getSession()
  const { error } = await supabase.from('worker_reward_payments').upsert(
    rows.map((row) => ({
      user_id: row.userId,
      reward_month: rewardMonthKey(year, month),
      amount: row.total,
      paid_at: paidAt,
      paid_by: auth.session?.user?.id ?? null,
    })),
    { onConflict: 'user_id,reward_month' },
  )
  if (error) throw error
}

export async function cancelRewardPaid(row, { year, month }) {
  const { error } = await supabase
    .from('worker_reward_payments')
    .delete()
    .eq('user_id', row.userId)
    .eq('reward_month', rewardMonthKey(year, month))
  if (error) throw error
}
