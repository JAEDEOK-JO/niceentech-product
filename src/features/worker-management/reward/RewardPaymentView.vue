<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { rewardPaymentState, rewardPaymentStateClass } from '@/features/worker/reward/rewardPayment'
import { rewardSearchQuery } from './rewardSearchBridge'
import { currentRewardDashboardMonth, isCurrentRewardDashboardMonth, shiftRewardDashboardMonth } from './rewardDashboardMonth'
import { cancelRewardPaid, fetchRewardPayments, markRewardPaid } from './rewardPayment.service'

const now = currentRewardDashboardMonth()
const year = ref(now.year)
const month = ref(now.month)
const rows = ref([])
const loading = ref(false)
const saving = ref('')
const message = ref('')

const won = (value) => `${Number(value || 0).toLocaleString('ko-KR')}원`
const formatDate = (value) =>
  new Intl.DateTimeFormat('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(value))

const paymentState = (row) => rewardPaymentState(row.total, row.paidAmount)
const stateClass = rewardPaymentStateClass

const needsPayment = (row) => row.total > 0 && (row.paidAmount === null || row.paidAmount < row.total)

const isCurrentMonth = computed(() => isCurrentRewardDashboardMonth(year.value, month.value))

const visibleRows = computed(() => {
  const keyword = rewardSearchQuery.value.trim()
  if (!keyword) return rows.value
  return rows.value.filter((row) => [row.name, row.department].some((value) => String(value || '').includes(keyword)))
})

const summary = computed(() => {
  const total = rows.value.reduce((sum, row) => sum + row.total, 0)
  const paid = rows.value.reduce((sum, row) => sum + Math.min(row.paidAmount ?? 0, row.total), 0)
  return { people: rows.value.filter((row) => row.total > 0).length, total, paid, unpaid: total - paid }
})

const unpaidRows = computed(() => rows.value.filter(needsPayment))

async function load() {
  loading.value = true
  message.value = ''
  try {
    rows.value = await fetchRewardPayments({ year: year.value, month: month.value })
  } catch {
    rows.value = []
    message.value = '불러오지 못했습니다.'
  } finally {
    loading.value = false
  }
}

async function run(key, task) {
  if (saving.value) return
  saving.value = key
  message.value = ''
  try {
    await task()
    await load()
  } catch {
    message.value = '처리에 실패했습니다.'
  } finally {
    saving.value = ''
  }
}

function pay(row) {
  run(row.userId, () => markRewardPaid([row], { year: year.value, month: month.value }))
}

const confirming = ref('')

const unpaidAmount = computed(() => unpaidRows.value.reduce((sum, row) => sum + row.total - (row.paidAmount ?? 0), 0))

function confirmFirst(key) {
  if (confirming.value === key) {
    confirming.value = ''
    return true
  }
  confirming.value = key
  return false
}

function payAll() {
  const targets = unpaidRows.value
  if (!targets.length || !confirmFirst('all')) return
  run('all', () => markRewardPaid(targets, { year: year.value, month: month.value }))
}

function cancel(row) {
  if (!confirmFirst(`cancel:${row.userId}`)) return
  run(row.userId, () => cancelRewardPaid(row, { year: year.value, month: month.value }))
}

function shiftMonth(delta) {
  const next = shiftRewardDashboardMonth(year.value, month.value, delta)
  year.value = next.year
  month.value = next.month
}

function showCurrentMonth() {
  const current = currentRewardDashboardMonth()
  year.value = current.year
  month.value = current.month
}

const monthButtonClass = 'h-9 rounded-lg text-sm font-extrabold disabled:opacity-40'
const cellClass = 'whitespace-nowrap border border-slate-200 px-3 py-3 text-center'

watch([year, month], load)
onMounted(load)
</script>

<template>
  <div class="grid gap-3">
    <div class="grid grid-cols-2 overflow-hidden rounded-xl border border-slate-200 bg-white md:grid-cols-4">
      <div class="min-w-0 px-1 py-2 text-center text-slate-800">
        <span class="block truncate text-[11px] font-bold text-slate-400">인원</span>
        <span class="mt-0.5 block truncate text-sm font-extrabold tabular-nums">{{ summary.people }}명</span>
      </div>
      <div class="min-w-0 border-l border-slate-200 px-1 py-2 text-center text-slate-800">
        <span class="block truncate text-[11px] font-bold text-slate-400">총 포상금</span>
        <span class="mt-0.5 block truncate text-sm font-extrabold tabular-nums">{{ won(summary.total) }}</span>
      </div>
      <div class="min-w-0 border-t border-slate-200 px-1 py-2 text-center text-emerald-700 md:border-l md:border-t-0">
        <span class="block truncate text-[11px] font-bold text-slate-400">입금완료</span>
        <span class="mt-0.5 block truncate text-sm font-extrabold tabular-nums">{{ won(summary.paid) }}</span>
      </div>
      <div class="min-w-0 border-l border-t border-slate-200 px-1 py-2 text-center text-amber-700 md:border-t-0">
        <span class="block truncate text-[11px] font-bold text-slate-400">미입금</span>
        <span class="mt-0.5 block truncate text-sm font-extrabold tabular-nums">{{ won(summary.unpaid) }}</span>
      </div>
    </div>

    <div class="grid gap-2 rounded-xl border border-slate-200 bg-white p-3">
      <div class="flex items-center justify-between gap-2">
        <p class="text-base font-extrabold text-slate-900">{{ year }}년 {{ month }}월</p>
        <button
          type="button"
          class="h-9 rounded-lg bg-slate-900 px-3 text-sm font-extrabold text-white disabled:opacity-40"
          :disabled="!unpaidRows.length || !!saving || loading"
          @click="payAll"
          @blur="confirming = ''"
        >
          {{ confirming === 'all' ? `${unpaidRows.length}명 ${won(unpaidAmount)} 입금 확인` : '전체 입금' }}
        </button>
      </div>
      <div class="grid grid-cols-3 gap-2">
        <button type="button" :class="[monthButtonClass, 'border border-slate-200 text-slate-700']" @click="shiftMonth(-1)">지난달</button>
        <button
          type="button"
          :class="[monthButtonClass, isCurrentMonth ? 'bg-slate-900 text-white' : 'border border-slate-200 text-slate-700']"
          @click="showCurrentMonth"
        >
          이번달
        </button>
        <button
          type="button"
          :class="[monthButtonClass, 'border border-slate-200 text-slate-700']"
          :disabled="isCurrentMonth"
          @click="shiftMonth(1)"
        >
          다음달
        </button>
      </div>
    </div>

    <p v-if="message" class="text-sm font-bold text-red-500">{{ message }}</p>
    <p v-if="loading" class="rounded-xl border border-slate-200 bg-white py-16 text-center text-sm font-bold text-slate-400">
      불러오는 중...
    </p>
    <div v-else class="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <p v-if="visibleRows.length === 0" class="py-16 text-center text-sm font-bold text-slate-400">없음</p>
      <div v-else class="overflow-x-auto">
        <table class="min-w-full border-collapse text-sm">
          <thead>
            <tr class="bg-slate-50 text-center text-xs font-bold text-slate-500">
              <th :class="cellClass">이름</th>
              <th :class="cellClass">승인</th>
              <th :class="cellClass">포상금</th>
              <th :class="cellClass">입금액</th>
              <th :class="cellClass">상태</th>
              <th :class="cellClass">입금일</th>
              <th :class="cellClass">처리</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in visibleRows" :key="row.userId" class="hover:bg-slate-50">
              <td :class="cellClass">
                <p class="font-extrabold text-slate-900">{{ row.name || '-' }}</p>
                <p class="mt-0.5 text-xs text-slate-400">{{ row.department || '-' }}</p>
              </td>
              <td :class="[cellClass, 'tabular-nums text-slate-700']">{{ row.count }}건</td>
              <td :class="[cellClass, 'font-extrabold tabular-nums text-slate-900']">{{ won(row.total) }}</td>
              <td :class="[cellClass, 'tabular-nums text-slate-700']">{{ row.paidAmount === null ? '-' : won(row.paidAmount) }}</td>
              <td :class="cellClass">
                <span class="rounded-full px-2.5 py-1 text-[11px] font-bold" :class="stateClass(paymentState(row))">
                  {{ paymentState(row) }}
                </span>
              </td>
              <td :class="[cellClass, 'text-xs text-slate-600']">{{ row.paidAt ? formatDate(row.paidAt) : '-' }}</td>
              <td :class="cellClass">
                <div class="flex justify-center gap-1.5">
                  <button
                    v-if="needsPayment(row)"
                    type="button"
                    class="rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-extrabold text-white disabled:opacity-40"
                    :disabled="!!saving"
                    @click="pay(row)"
                  >
                    {{ row.paidAmount === null ? '입금' : `${won(row.total - row.paidAmount)} 입금` }}
                  </button>
                  <button
                    v-if="row.paidAmount !== null"
                    type="button"
                    class="rounded-lg border px-2.5 py-1.5 text-xs font-extrabold disabled:opacity-40"
                    :class="confirming === `cancel:${row.userId}` ? 'border-rose-300 bg-rose-50 text-rose-600' : 'border-slate-200 text-slate-600'"
                    :disabled="!!saving"
                    @click="cancel(row)"
                    @blur="confirming = ''"
                  >
                    {{ confirming === `cancel:${row.userId}` ? '취소 확인' : '취소' }}
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>
