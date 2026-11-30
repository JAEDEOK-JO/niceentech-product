import { supabase } from '@/lib/supabase'

export function rewardPaymentState(total, paidAmount) {
  if (paidAmount === null || paidAmount === undefined) return total > 0 ? '미입금' : '-'
  if (paidAmount === total) return '입금완료'
  if (paidAmount < total) return '추가 입금'
  return '초과 입금'
}

export function rewardPaymentStateClass(state) {
  if (state === '입금완료') return 'bg-emerald-100 text-emerald-700'
  if (state === '미입금') return 'bg-amber-100 text-amber-700'
  if (state === '-') return 'text-slate-300'
  return 'bg-red-100 text-red-600'
}

export async function fetchMyRewardPayments(userId) {
  const { data, error } = await supabase
    .from('worker_reward_payments')
    .select('reward_month,amount,paid_at')
    .eq('user_id', userId)
  if (error) throw error
  return data ?? []
}
