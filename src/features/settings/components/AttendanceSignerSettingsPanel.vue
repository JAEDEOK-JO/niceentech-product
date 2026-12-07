<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import {
  SIGNER_ROLES,
  addAttendanceSigner,
  attendanceSigners,
  deleteAttendanceSigner,
  loadAttendanceSigners,
  signerName,
} from '@/features/attendance/utils/attendanceSignerStore'
import { fetchCapabilityDirectory } from '@/features/settings/services/userCapabilitySettings.service'

const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })

const saving = ref(false)
const profiles = ref([])

const nameOptions = computed(() => {
  const seen = new Set()
  return profiles.value.filter((profile) => {
    const key = `${profile.name}|${profile.department}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
})

const departmentOptions = computed(() =>
  [...new Set(profiles.value.map((profile) => profile.department).filter(Boolean))].sort(),
)
const errorMessage = ref('')
const forms = reactive(Object.fromEntries(
  SIGNER_ROLES.map((role) => [role, { name: '', department: '', startDate: today }]),
))

const rowsByRole = computed(() => Object.fromEntries(
  SIGNER_ROLES.map((role) => [
    role,
    attendanceSigners.value
      .filter((row) => row.role === role)
      .sort((a, b) => a.department.localeCompare(b.department) || b.start_date.localeCompare(a.start_date)),
  ]),
))

const isCurrent = (row) => signerName(row.role, row.department, today) === row.name
  && !attendanceSigners.value.some((other) => other.role === row.role
    && other.department === row.department
    && other.start_date > row.start_date
    && other.start_date <= today)

async function run(task) {
  if (saving.value) return
  saving.value = true
  errorMessage.value = ''
  try {
    await task()
  } catch {
    errorMessage.value = '저장에 실패했습니다.'
  } finally {
    saving.value = false
  }
}

function add(role) {
  const form = forms[role]
  if (!form.name.trim() || !form.startDate) return
  return run(async () => {
    await addAttendanceSigner({ role, department: form.department, name: form.name, startDate: form.startDate })
    form.name = ''
    form.department = ''
  })
}

function remove(row) {
  if (!row.id) return
  if (!window.confirm(`${row.role} ${row.name} (${row.start_date}~)을 삭제할까요?`)) return
  return run(() => deleteAttendanceSigner(row.id))
}

onMounted(async () => {
  void loadAttendanceSigners()
  try {
    profiles.value = (await fetchCapabilityDirectory()).profiles
  } catch {
    errorMessage.value = '직원 목록을 불러오지 못했습니다.'
  }
})
</script>

<template>
  <div class="grid gap-6">
    <div class="border-b border-slate-200 pb-4">
      <p class="text-sm font-bold text-slate-500">설정</p>
      <h1 class="mt-1 text-2xl font-extrabold text-slate-900">결재 서명</h1>
    </div>
    <p v-if="errorMessage" class="text-sm font-bold text-rose-600">{{ errorMessage }}</p>

    <section v-for="role in SIGNER_ROLES" :key="role" class="grid gap-2">
      <h2 class="text-sm font-extrabold text-slate-900">{{ role }}</h2>
      <div class="overflow-hidden rounded-xl border border-slate-200">
        <table class="w-full text-sm">
          <thead class="bg-slate-50 text-xs font-bold text-slate-500">
            <tr>
              <th v-if="role === '부서장'" class="px-3 py-2 text-left">부서</th>
              <th class="px-3 py-2 text-left">이름</th>
              <th class="px-3 py-2 text-left">시작일</th>
              <th class="w-16 px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rowsByRole[role]" :key="row.id ?? `${row.department}-${row.start_date}`" class="border-t border-slate-100">
              <td v-if="role === '부서장'" class="px-3 py-2 font-bold text-slate-700">{{ row.department || '전체' }}</td>
              <td class="px-3 py-2 font-bold text-slate-900">
                {{ row.name }}
                <span v-if="isCurrent(row)" class="ml-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-extrabold text-emerald-700">현재</span>
              </td>
              <td class="px-3 py-2 text-slate-600">{{ row.start_date }}</td>
              <td class="px-3 py-2 text-right">
                <button
                  v-if="row.id"
                  type="button"
                  class="text-xs font-extrabold text-rose-600 disabled:opacity-40"
                  :disabled="saving"
                  @click="remove(row)"
                >삭제</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <form class="flex flex-wrap gap-2" @submit.prevent="add(role)">
        <select
          v-if="role === '부서장'"
          v-model="forms[role].department"
          class="h-10 w-36 rounded-xl border border-slate-200 bg-white px-3 text-sm"
        >
          <option value="">전체</option>
          <option v-for="department in departmentOptions" :key="department" :value="department">{{ department }}</option>
        </select>
        <select
          v-model="forms[role].name"
          class="h-10 w-48 rounded-xl border border-slate-200 bg-white px-3 text-sm"
        >
          <option value="" disabled>이름</option>
          <option
            v-for="profile in nameOptions"
            :key="`${profile.name}|${profile.department}`"
            :value="profile.name"
          >{{ profile.name }}{{ profile.department ? ` (${profile.department})` : '' }}</option>
        </select>
        <input
          v-model="forms[role].startDate"
          type="date"
          class="h-10 rounded-xl border border-slate-200 px-3 text-sm"
        />
        <button
          type="submit"
          class="h-10 rounded-xl bg-slate-900 px-4 text-sm font-extrabold text-white disabled:opacity-40"
          :disabled="saving || !forms[role].name.trim() || !forms[role].startDate"
        >추가</button>
      </form>
    </section>
  </div>
</template>
