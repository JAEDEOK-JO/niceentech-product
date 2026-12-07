<script setup>
import { computed, ref, watch } from 'vue'
import { normalizeWorkerDepartment } from '@/features/worker/workerDepartmentOptions'

const props = defineProps({
  item: { type: Object, required: true },
  departments: { type: Array, default: () => [] },
  nationalities: { type: Array, default: () => [] },
  saving: { type: Boolean, default: false },
  stale: { type: Boolean, default: false },
})

const emit = defineEmits(['approve', 'save', 'remove'])

const editing = ref(false)
const name = ref('')
const department = ref('')
const clockId = ref('')
const leave = ref(0)
const isFullTime = ref(true)
const nationality = ref('')
const hireDate = ref('')
const homeLeaveStart = ref('')
const homeLeaveEnd = ref('')

const day = (value) => String(value ?? '').slice(0, 10)

const itemDepartment = (item) => (item?.isWorker === false
  ? item?.department || ''
  : normalizeWorkerDepartment(item?.assigned_department) || item?.assigned_department || '')

function reset() {
  const item = props.item
  name.value = item?.name || ''
  department.value = itemDepartment(item)
  clockId.value = item?.employee_code || ''
  leave.value = Number(item?.remainingAnnualLeave ?? 0)
  isFullTime.value = item?.is_full_time !== false
  nationality.value = item?.nationality || ''
  hireDate.value = day(item?.hire_date)
  homeLeaveStart.value = day(item?.home_leave_start)
  homeLeaveEnd.value = day(item?.home_leave_end)
}

// 저장에 성공하면 부모가 item 값을 바꾸므로 보기 모드로 돌아간다
watch(
  () => props.item,
  () => {
    reset()
    editing.value = false
  },
  { immediate: true, deep: true },
)

const departmentOptions = computed(() => {
  const values = props.departments.map((value) => String(value))
  if (department.value && !values.includes(department.value)) values.push(department.value)
  return values
})

const nationalityOptions = computed(() => {
  const values = props.nationalities.map((value) => String(value))
  if (nationality.value && !values.includes(nationality.value)) values.push(nationality.value)
  return values
})

const loginId = computed(() => String(props.item.email ?? '').replace(/@niceentech\.kr$/i, ''))

// 26.01.01 08:00 형식 (한국 시간)
function shortDate(value, withTime) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  const text = date.toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' })
  const dayText = text.slice(2, 10).replaceAll('-', '.')
  return withTime ? `${dayText} ${text.slice(11, 16)}` : dayText
}

const joinedAt = computed(() => shortDate(props.item.created_at, false))

const lastSignIn = computed(() => shortDate(props.item.lastSignInAt, true))

const homeLeaveText = computed(() => {
  const start = day(props.item.home_leave_start)
  const end = day(props.item.home_leave_end)
  if (!start && !end) return '-'
  return `${start || '?'} ~ ${end || '?'}`
})

function setClockId(event) {
  clockId.value = String(event.target.value ?? '').replace(/\D/g, '').slice(0, 8)
}

function startEdit() {
  reset()
  editing.value = true
}

function cancel() {
  reset()
  editing.value = false
}

function save() {
  emit('save', {
    id: props.item.id,
    name: name.value.trim(),
    assignedDepartment: department.value,
    employeeCode: clockId.value,
    remainingAnnualLeave: leave.value,
    isFullTime: isFullTime.value,
    nationality: nationality.value,
    hireDate: hireDate.value,
    homeLeaveStart: homeLeaveStart.value,
    homeLeaveEnd: homeLeaveEnd.value,
  })
}

const cell = 'border border-slate-200 px-3 py-2 text-center whitespace-nowrap'
const field = 'rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-center'
</script>

<template>
  <tr :class="editing ? 'bg-sky-50/60' : stale ? 'bg-red-50/60' : ''">
    <td :class="[cell, 'text-slate-600']">
      {{ lastSignIn }}
      <span v-if="stale" class="ml-1 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-extrabold text-red-600">중복</span>
    </td>
    <template v-if="editing">
      <td :class="cell">
        <input v-model="name" type="text" :class="[field, 'w-28 font-extrabold text-slate-900']" />
      </td>
      <td :class="cell">
        <select v-model="department" :class="[field, 'w-24 text-slate-700']">
          <option value="">-</option>
          <option v-for="option in departmentOptions" :key="option" :value="option">{{ option }}</option>
        </select>
      </td>
      <td :class="cell">
        <input :value="clockId" inputmode="numeric" :class="[field, 'w-24 font-mono font-bold text-slate-900']" @input="setClockId" />
      </td>
      <td :class="cell">
        <input v-model.number="leave" type="number" min="0" step="0.5" :class="[field, 'w-16 font-extrabold text-slate-900']" />
      </td>
      <td :class="cell">
        <select v-model="isFullTime" :class="[field, 'w-20 text-slate-700']">
          <option :value="true">정직원</option>
          <option :value="false">계약직</option>
        </select>
      </td>
      <td :class="cell">
        <select v-model="nationality" :class="[field, 'w-20 text-slate-700']">
          <option value="">-</option>
          <option v-for="option in nationalityOptions" :key="option" :value="option">{{ option }}</option>
        </select>
      </td>
      <td :class="cell">
        <input v-model="hireDate" type="date" :class="[field, 'text-slate-700']" />
      </td>
      <td :class="cell">
        <div class="flex flex-col items-center gap-1">
          <input v-model="homeLeaveStart" type="date" :class="[field, 'text-slate-700']" />
          <input v-model="homeLeaveEnd" type="date" :min="homeLeaveStart || undefined" :class="[field, 'text-slate-700']" />
        </div>
      </td>
    </template>
    <template v-else>
      <td :class="[cell, 'font-extrabold text-slate-900']">{{ item.name || '-' }}</td>
      <td :class="[cell, 'text-slate-700']">{{ itemDepartment(item) || '-' }}</td>
      <td :class="[cell, 'font-mono font-bold text-slate-700']">{{ item.employee_code || '-' }}</td>
      <td :class="[cell, 'font-extrabold text-slate-900']">{{ Number(item.remainingAnnualLeave ?? 0) }}</td>
      <td :class="cell">
        <span
          class="rounded-full px-2 py-0.5 text-[11px] font-bold"
          :class="item.is_full_time === false ? 'bg-slate-100 text-slate-600' : 'bg-emerald-100 text-emerald-700'"
        >{{ item.is_full_time === false ? '계약직' : '정직원' }}</span>
      </td>
      <td :class="[cell, 'text-slate-700']">{{ item.nationality || '-' }}</td>
      <td :class="[cell, 'text-slate-600']">{{ day(item.hire_date) || '-' }}</td>
      <td :class="[cell, 'text-slate-600']">{{ homeLeaveText }}</td>
    </template>
    <td :class="[cell, 'text-slate-600']">{{ loginId || '-' }}</td>
    <td :class="[cell, 'text-slate-600']">{{ joinedAt }}</td>
    <td :class="cell">
      <span
        class="rounded-full px-2.5 py-1 text-[11px] font-bold"
        :class="item.activate ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'"
      >
        {{ item.activate ? '승인' : '대기' }}
      </span>
    </td>
    <td :class="cell">
      <div class="flex justify-center gap-1.5">
        <template v-if="editing">
          <button
            type="button"
            class="rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-extrabold text-white disabled:opacity-40"
            :disabled="saving"
            @click="save"
          >저장</button>
          <button
            type="button"
            class="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-extrabold text-slate-700 disabled:opacity-40"
            :disabled="saving"
            @click="cancel"
          >취소</button>
        </template>
        <template v-else>
          <button
            type="button"
            class="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-extrabold text-slate-700 disabled:opacity-40"
            :disabled="saving"
            @click="startEdit"
          >수정</button>
          <button
            v-if="!item.activate"
            type="button"
            class="rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-extrabold text-white disabled:opacity-40"
            :disabled="saving"
            @click="emit('approve', item)"
          >승인</button>
          <button
            type="button"
            class="rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-extrabold text-red-600 disabled:opacity-40"
            :disabled="saving"
            @click="emit('remove', item)"
          >삭제</button>
        </template>
      </div>
    </td>
  </tr>
</template>
