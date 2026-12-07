<script setup>
import { computed, onMounted, ref } from 'vue'
import { useDialog } from '@/composables/useDialog'
import { WORKER_DEPARTMENTS } from '@/features/worker/workerDepartmentOptions'
import WorkerClockMatch from './WorkerClockMatch.vue'
import WorkerSignupRow from './WorkerSignupRow.vue'
import { saveWorkerLeave } from './workerAnnualLeave'
import { fetchEmployeeOptionGroups } from '@/features/attendance/services/employeeOptions.service'
import {
  approveStaffAccount,
  approveWorkerSignup,
  deleteWorkerSignup,
  fetchAllAccounts,
  staleDuplicateIds,
  updateStaffAccount,
  updateWorkerSignup,
} from './workerSignup.service'

const { confirm } = useDialog()
const items = ref([])
const workers = computed(() => items.value.filter((item) => item.isWorker))
const departments = computed(() => {
  const names = new Set(WORKER_DEPARTMENTS)
  for (const item of items.value) {
    const name = String(item.isWorker ? '' : item.department ?? '').trim()
    if (name) names.add(name)
  }
  return [...names]
})
const nationalities = ref([])
// 최근 로그인 순, 로그인 기록이 없으면 맨 뒤
const sortedItems = computed(() => [...items.value].sort((left, right) =>
  String(right.lastSignInAt ?? '').localeCompare(String(left.lastSignInAt ?? ''))))
const staleIds = computed(() => staleDuplicateIds(items.value))
const cleaning = ref(false)
const loading = ref(false)
const savingId = ref('')
const message = ref('')

function loginId(email) {
  return String(email ?? '').replace(/@niceentech\.kr$/i, '')
}

async function load() {
  loading.value = true
  message.value = ''
  try {
    const [accounts, options] = await Promise.all([
      fetchAllAccounts(),
      fetchEmployeeOptionGroups().catch(() => null),
    ])
    items.value = accounts
    nationalities.value = options?.nationalities ?? []
  } catch {
    items.value = []
    message.value = '불러오지 못했습니다.'
  } finally {
    loading.value = false
  }
}

async function handleApprove(item) {
  if (savingId.value || item.activate) return
  savingId.value = item.id
  message.value = ''
  const result = item.isWorker === false ? await approveStaffAccount(item.id) : await approveWorkerSignup(item.id)
  savingId.value = ''
  if (!result.ok) {
    message.value = result.message
    return
  }
  item.activate = true
}

async function handleSave(payload) {
  if (savingId.value) return
  if (!payload.name) {
    message.value = '이름을 입력해 주세요.'
    return
  }
  savingId.value = payload.id
  message.value = ''
  const target = items.value.find((row) => row.id === payload.id)
  const result = target?.isWorker === false
    ? await updateStaffAccount(payload.id, payload)
    : await updateWorkerSignup(payload.id, payload)
  if (!result.ok) {
    savingId.value = ''
    message.value = result.message
    return
  }
  const leave = await saveWorkerLeave(
    { ...payload, assigned_department: payload.assignedDepartment || target?.department },
    payload.remainingAnnualLeave,
  )
  savingId.value = ''
  if (!leave.ok) {
    message.value = leave.message
    return
  }
  // 새 객체로 바꿔 행이 보기 모드로 돌아가게 한다
  items.value = items.value.map((row) => {
    if (row.id !== payload.id) return row
    const next = { ...row, ...result.item, remainingAnnualLeave: leave.remainingAnnualLeave }
    if (row.isWorker !== false) next.department = row.department
    return next
  })
}

async function handleRemove(item) {
  if (savingId.value) return
  const ok = await confirm(`${loginId(item.email) || item.name} 아이디를 삭제할까요?`, { confirmText: '삭제' })
  if (!ok) return
  savingId.value = item.id
  message.value = ''
  const result = await deleteWorkerSignup(item.id)
  savingId.value = ''
  if (!result.ok) {
    message.value = result.message
    return
  }
  items.value = items.value.filter((row) => row.id !== item.id)
}

// 이름이 같은 계정 중 최근 로그인 계정만 남기고 지운다
async function cleanDuplicates() {
  if (savingId.value || cleaning.value) return
  const targets = items.value.filter((row) => staleIds.value.has(row.id))
  if (targets.length === 0) return
  const lines = targets.map((row) => `${row.name} (${loginId(row.email) || '-'}, 최근 로그인 ${String(row.lastSignInAt ?? '').slice(0, 10) || '없음'})`)
  const ok = await confirm(`아래 ${targets.length}개 계정을 삭제할까요?\n\n${lines.join('\n')}`, { confirmText: '삭제' })
  if (!ok) return
  cleaning.value = true
  message.value = ''
  const failed = []
  for (const row of targets) {
    const result = await deleteWorkerSignup(row.id)
    if (result.ok) items.value = items.value.filter((item) => item.id !== row.id)
    else failed.push(`${row.name}(${loginId(row.email) || '-'}): ${result.message}`)
  }
  cleaning.value = false
  if (failed.length) message.value = `삭제하지 못한 계정 - ${failed.join(', ')}`
}

onMounted(load)
</script>

<template>
  <section>
    <p v-if="loading" class="py-14 text-center text-sm text-slate-400">불러오는 중...</p>
    <template v-else>
      <WorkerClockMatch :workers="workers" @saved="load" />
      <div v-if="staleIds.size" class="mb-3 flex justify-end">
        <button
          type="button"
          class="rounded-lg border border-red-200 bg-white px-3 py-2 text-sm font-extrabold text-red-600 disabled:opacity-40"
          :disabled="cleaning || !!savingId"
          @click="cleanDuplicates"
        >{{ cleaning ? '정리 중...' : `중복 정리 ${staleIds.size}` }}</button>
      </div>
      <p v-if="message" class="mb-3 text-center text-sm font-bold text-red-500">{{ message }}</p>
      <p v-if="items.length === 0" class="rounded-xl border border-dashed border-slate-200 bg-white py-14 text-center text-sm text-slate-400">없음</p>
      <div v-else class="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table class="min-w-full border-collapse text-sm">
          <thead>
            <tr class="bg-slate-50 text-center text-xs font-bold text-slate-500">
              <th class="border border-slate-200 px-4 py-3">최근 로그인</th>
              <th class="border border-slate-200 px-4 py-3">이름</th>
              <th class="border border-slate-200 px-4 py-3">담당</th>
              <th class="border border-slate-200 px-4 py-3">사번</th>
              <th class="border border-slate-200 px-4 py-3">연차</th>
              <th class="border border-slate-200 px-4 py-3">구분</th>
              <th class="border border-slate-200 px-4 py-3">국적</th>
              <th class="border border-slate-200 px-4 py-3">입사일</th>
              <th class="border border-slate-200 px-4 py-3">귀국휴가</th>
              <th class="border border-slate-200 px-4 py-3">아이디</th>
              <th class="border border-slate-200 px-4 py-3">가입일</th>
              <th class="border border-slate-200 px-4 py-3">상태</th>
              <th class="border border-slate-200 px-4 py-3">처리</th>
            </tr>
          </thead>
          <tbody>
            <WorkerSignupRow
              v-for="item in sortedItems"
              :key="item.id"
              :item="item"
              :departments="departments"
              :nationalities="nationalities"
              :stale="staleIds.has(item.id)"
              :saving="savingId === item.id"
              @approve="handleApprove"
              @save="handleSave"
              @remove="handleRemove"
            />
          </tbody>
        </table>
      </div>
    </template>
  </section>
</template>
