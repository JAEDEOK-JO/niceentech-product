<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { TriangleAlert } from 'lucide-vue-next'
import { vVirtualKeyboard } from '@/features/virtual-keyboard/directives/vVirtualKeyboard'
import { joinSortedAreas, joinSortedDrawingNos } from '@/features/quality-list/services/mergeFieldOrder'
import type { QualityListRow } from '@/features/quality-list/types/quality'

const COUNT_FIELDS = [
  { key: 'a32', label: '32A' },
  { key: 'a40', label: '40A' },
  { key: 'a50', label: '50A' },
  { key: 'a65', label: '65A' },
  { key: 'm65', label: '65A' },
  { key: 'm80', label: '80A' },
  { key: 'm100', label: '100A' },
  { key: 'm125', label: '125A' },
  { key: 'm150', label: '150A' },
  { key: 'm200', label: '200A' },
] as const

const props = defineProps<{
  open: boolean
  items: QualityListRow[]
  busy?: boolean
}>()

const emit = defineEmits<{
  close: []
  confirm: [rows: QualityListRow[], payload: { initial: string; area: string }]
}>()

const step = ref<'pick' | 'form'>('pick')
const checkedIds = ref<number[]>([])
const initial = ref('')
const area = ref('')

// 확관에 증지 번호가 이미 부여된 줄. 합치면 번호가 지워진다.
function hasLotNumber(row: QualityListRow) {
  return Number(row.lotNumStartH ?? 0) > 0 || Number(row.lotNumEndH ?? 0) > 0
}

function lotNumberLabel(row: QualityListRow) {
  const start = Number(row.lotNumStartH ?? 0)
  const end = Number(row.lotNumEndH ?? 0)
  return end > 0 && end !== start ? `${start} ~ ${end}` : String(start || end)
}

const numberedRows = computed(() => checkedRows.value.filter(hasLotNumber))

function siteKey(row: QualityListRow) {
  return `${row.company}\0${row.place}`
}

watch(
  () => props.open,
  (open) => {
    if (!open) return
    step.value = 'pick'
    checkedIds.value = []
    initial.value = ''
    area.value = ''
  },
)

const groups = computed(() => {
  const grouped = new Map<string, QualityListRow[]>()
  for (const row of props.items) {
    const key = siteKey(row)
    const list = grouped.get(key) ?? []
    list.push(row)
    grouped.set(key, list)
  }
  return [...grouped.entries()]
    .filter(([, rows]) => rows.length >= 2)
    .map(([key, rows]) => ({
      key,
      label: `${rows[0].company} ${rows[0].place}`.trim(),
      rows,
    }))
})

const checkedRows = computed(() => {
  const selected = new Set(checkedIds.value)
  return props.items.filter((row) => selected.has(row.id))
})

const siteLabel = computed(() => {
  const row = checkedRows.value[0]
  if (!row) return ''
  return `${row.company} ${row.place}`.trim()
})

const sums = computed(() =>
  COUNT_FIELDS.map((field) => ({
    ...field,
    value: checkedRows.value.reduce((sum, row) => sum + Number(row[field.key] ?? 0), 0),
  })).filter((field) => field.value > 0),
)

function toggleRow(row: QualityListRow) {
  if (props.busy) return
  const selectedKey = checkedRows.value[0] ? siteKey(checkedRows.value[0]) : ''
  if (selectedKey && selectedKey !== siteKey(row)) {
    checkedIds.value = [row.id]
    return
  }
  checkedIds.value = checkedIds.value.includes(row.id)
    ? checkedIds.value.filter((id) => id !== row.id)
    : [...checkedIds.value, row.id]
}

function goForm() {
  if (checkedRows.value.length < 2) return
  initial.value = joinSortedDrawingNos(checkedRows.value.map((row) => row.initial))
  area.value = joinSortedAreas(checkedRows.value.map((row) => row.area))
  step.value = 'form'
}

function submit() {
  if (props.busy || checkedRows.value.length < 2) return
  if (
    numberedRows.value.length > 0 &&
    !window.confirm('증지 번호가 이미 부여된 항목이 있습니다. 합치면 번호가 지워져 꼬일 수 있습니다. 합칠까요?')
  ) return
  emit('confirm', checkedRows.value, { initial: initial.value, area: area.value })
}
</script>

<template>
  <div v-if="open" class="merge-overlay">
    <div class="merge-box">
      <div class="merge-head">
        <p class="merge-title">합치기</p>
        <button type="button" class="merge-close" :disabled="busy" @click="emit('close')">닫기</button>
      </div>

      <template v-if="step === 'pick'">
        <div class="merge-list">
          <section v-for="group in groups" :key="group.key" class="merge-group">
            <p class="merge-site">{{ group.label }}</p>
            <label v-for="row in group.rows" :key="row.id" class="merge-check" :class="{ 'merge-check--warn': hasLotNumber(row) }">
              <input
                type="checkbox"
                :checked="checkedIds.includes(row.id)"
                :disabled="busy"
                @change="toggleRow(row)"
              />
              <span>{{ row.initial || '-' }}</span>
              <span class="merge-area">
                {{ row.area || '-' }}
                <template v-if="hasLotNumber(row)">
                  <span class="merge-alert"><TriangleAlert class="merge-alert-icon" :stroke-width="2.6" />경고</span>
                  <span class="merge-lot">증지 {{ lotNumberLabel(row) }}</span>
                </template>
              </span>
            </label>
          </section>
        </div>
        <button type="button" class="merge-submit" :disabled="checkedRows.length < 2" @click="goForm">합치기</button>
      </template>

      <template v-else>
        <p class="merge-site">{{ siteLabel }}</p>
        <label class="merge-field">
          <span>도번</span>
          <input v-model="initial" v-virtual-keyboard type="text" :disabled="busy" />
        </label>
        <label class="merge-field">
          <span>구역명</span>
          <input v-model="area" v-virtual-keyboard type="text" :disabled="busy" />
        </label>
        <div v-if="numberedRows.length" class="merge-warn">
          <p class="merge-warn-title"><span class="merge-alert"><TriangleAlert class="merge-alert-icon" :stroke-width="2.6" />경고</span>증지 번호가 이미 부여된 항목이 있습니다. 합치기 전에 확인하세요.</p>
          <p v-for="row in numberedRows" :key="row.id" class="merge-warn-row">
            {{ row.initial || '-' }} · {{ row.area || '-' }} · 증지 {{ lotNumberLabel(row) }}
          </p>
        </div>
        <div v-if="sums.length" class="merge-sums">
          <span v-for="field in sums" :key="field.key">{{ field.label }} {{ field.value }}</span>
        </div>
        <button type="button" class="merge-submit" :disabled="busy" @click="submit">합치기</button>
      </template>
    </div>
  </div>
</template>

<style scoped>
.merge-overlay {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(15, 23, 42, 0.5);
  padding: 16px;
}

.merge-box {
  display: flex;
  width: 100%;
  max-width: 520px;
  max-height: min(80vh, 720px);
  flex-direction: column;
  padding: 24px;
  border: 1px solid #e2e8f0;
  border-radius: 16px;
  background: #fff;
  box-shadow: 0 20px 48px rgba(15, 23, 42, 0.18);
}

.merge-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.merge-title {
  margin: 0;
  font-size: 15px;
  font-weight: 800;
  color: #0f172a;
}

.merge-close {
  padding: 0;
  border: none;
  background: transparent;
  color: #94a3b8;
  font-size: 12px;
  cursor: pointer;
}

.merge-list {
  min-height: 0;
  margin-top: 14px;
  overflow: auto;
}

.merge-group + .merge-group {
  margin-top: 16px;
}

.merge-site {
  margin: 14px 0 0;
  font-size: 14px;
  font-weight: 800;
  color: #0f172a;
}

.merge-group .merge-site {
  margin-top: 0;
}

.merge-check {
  display: grid;
  grid-template-columns: 18px minmax(72px, 120px) 1fr;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  font-size: 13px;
  font-weight: 700;
  color: #0f172a;
}

.merge-area {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.merge-check--warn {
  margin-left: -8px;
  margin-right: -8px;
  padding: 6px 8px;
  border: 2px solid #dc2626;
  border-radius: 10px;
  background: #fef2f2;
}

.merge-alert {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 6px;
  background: #dc2626;
  color: #fff;
  font-size: 12px;
  font-weight: 900;
  white-space: nowrap;
}

.merge-alert-icon {
  width: 14px;
  height: 14px;
}

.merge-lot {
  color: #b91c1c;
  font-size: 12px;
  font-weight: 800;
  white-space: nowrap;
}

.merge-warn {
  margin-top: 14px;
  padding: 10px 12px;
  border: 2px solid #dc2626;
  border-radius: 10px;
  background: #fef2f2;
}

.merge-warn-title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: 0;
  color: #b91c1c;
  font-size: 13px;
  font-weight: 800;
}

.merge-warn-row {
  margin: 4px 0 0;
  color: #7f1d1d;
  font-size: 12px;
  font-weight: 700;
}

.merge-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 14px;
  font-size: 12px;
  font-weight: 700;
  color: #475569;
}

.merge-field input {
  height: 36px;
  padding: 0 10px;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 700;
  color: #0f172a;
}

.merge-sums {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 14px;
}

.merge-sums span {
  padding: 4px 8px;
  border-radius: 999px;
  background: #f1f5f9;
  color: #0f172a;
  font-size: 12px;
  font-weight: 800;
}

.merge-submit {
  width: 100%;
  margin-top: 16px;
  padding: 12px 0;
  border: none;
  border-radius: 10px;
  background: #0f172a;
  color: #fff;
  font-size: 14px;
  font-weight: 800;
  cursor: pointer;
}

.merge-submit:disabled,
.merge-close:disabled {
  cursor: default;
  opacity: 0.6;
}
</style>
