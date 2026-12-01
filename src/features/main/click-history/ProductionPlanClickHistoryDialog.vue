<script setup>
import { computed, ref, watch } from 'vue'
import { Search } from 'lucide-vue-next'
import {
  fetchClickHistory,
  formatHistoryTime,
  historyFieldTone,
  historyValueBadge,
} from '@/features/main/click-history/fetchClickHistory'

const props = defineProps({
  open: { type: Boolean, default: false },
  testDate: { type: String, default: '' },
})

const emit = defineEmits(['close'])

const rows = ref([])
const loading = ref(false)
const error = ref('')
const keyword = ref('')

const load = async () => {
  loading.value = true
  error.value = ''
  const result = await fetchClickHistory(props.testDate)
  loading.value = false
  if (!result.ok) {
    rows.value = []
    error.value = '히스토리 조회 실패'
    return
  }
  rows.value = result.rows
}

watch(
  () => [props.open, props.testDate],
  ([open]) => {
    if (!open) return
    keyword.value = ''
    void load()
  },
)

const normalize = (value) => String(value ?? '').toLowerCase().replace(/\s+/g, '')

const filteredRows = computed(() => {
  const query = normalize(keyword.value)
  if (!query) return rows.value
  return rows.value.filter((row) =>
    normalize([
      row.changed_by_name,
      row.company,
      row.place,
      row.area,
      row.initial,
      row.field_label,
    ].join(' ')).includes(query),
  )
})
</script>

<template>
  <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 px-3 md:px-4">
    <div class="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
      <div class="flex items-center justify-between gap-3 bg-orange-600 px-5 py-3 text-white">
        <div class="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <h2 class="shrink-0 text-base font-extrabold">히스토리</h2>
          <span class="truncate text-sm font-semibold text-orange-100">{{ testDate }}</span>
          <span class="text-xs font-semibold text-orange-200">3개월이 지난 기록은 삭제됩니다</span>
        </div>
        <button
          type="button"
          class="h-8 shrink-0 rounded-lg bg-white/15 px-3 text-sm font-bold text-white hover:bg-white/25"
          @click="emit('close')"
        >
          닫기
        </button>
      </div>

      <div class="flex items-center gap-3 border-b border-slate-200 px-5 py-3">
        <div class="relative min-w-0 flex-1">
          <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            v-model="keyword"
            type="text"
            class="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-orange-400 focus:bg-white focus:ring-2 focus:ring-orange-100"
            placeholder="이름, 회사, 현장, 구역, 도번, 항목"
          />
        </div>
        <span class="shrink-0 text-sm font-bold text-slate-500">{{ filteredRows.length }}건</span>
      </div>

      <div class="min-h-0 flex-1 overflow-auto">
        <table class="w-full min-w-[720px] text-left text-sm">
          <thead class="sticky top-0 z-10 bg-slate-50 text-xs text-slate-500">
            <tr class="border-b border-slate-200">
              <th class="whitespace-nowrap px-4 py-2.5 font-bold">시간</th>
              <th class="whitespace-nowrap px-4 py-2.5 font-bold">이름</th>
              <th class="px-4 py-2.5 font-bold">회사 / 현장 / 구역</th>
              <th class="whitespace-nowrap px-4 py-2.5 font-bold">항목</th>
              <th class="whitespace-nowrap px-4 py-2.5 font-bold">변경</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in filteredRows"
              :key="row.id"
              class="border-b border-slate-100 text-slate-800 hover:bg-orange-50/60"
            >
              <td class="whitespace-nowrap px-4 py-2.5 text-xs tabular-nums text-slate-500">{{ formatHistoryTime(row.changed_at) }}</td>
              <td class="whitespace-nowrap px-4 py-2.5 font-bold text-slate-900">{{ row.changed_by_name || '-' }}</td>
              <td class="px-4 py-2.5">
                <div class="font-semibold text-slate-900">{{ row.company || '-' }}</div>
                <div class="text-xs text-slate-500">
                  {{ [row.place, row.area].filter(Boolean).join(' · ') }}
                  <span v-if="row.initial" class="ml-1 text-slate-400">도번 {{ row.initial }}</span>
                </div>
              </td>
              <td class="whitespace-nowrap px-4 py-2.5">
                <span
                  class="inline-flex rounded-md px-2 py-0.5 text-xs font-bold text-white"
                  :class="historyFieldTone(row.field)"
                >
                  {{ row.field_label }}
                </span>
              </td>
              <td class="whitespace-nowrap px-4 py-2.5">
                <div class="flex items-center gap-1.5">
                  <span
                    class="inline-flex rounded-full border px-2 py-0.5 text-xs font-bold"
                    :class="historyValueBadge(row.field, row.old_value).tone"
                  >
                    {{ historyValueBadge(row.field, row.old_value).text }}
                  </span>
                  <span class="text-slate-400">→</span>
                  <span
                    class="inline-flex rounded-full border px-2 py-0.5 text-xs font-bold"
                    :class="historyValueBadge(row.field, row.new_value).tone"
                  >
                    {{ historyValueBadge(row.field, row.new_value).text }}
                  </span>
                </div>
              </td>
            </tr>
            <tr v-if="loading">
              <td colspan="5" class="px-4 py-10 text-center text-sm text-slate-400">불러오는 중</td>
            </tr>
            <tr v-else-if="error">
              <td colspan="5" class="px-4 py-10 text-center text-sm font-semibold text-rose-600">{{ error }}</td>
            </tr>
            <tr v-else-if="filteredRows.length === 0">
              <td colspan="5" class="px-4 py-10 text-center text-sm text-slate-400">기록 없음</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>
