<script setup>
import { ref, watch } from 'vue'
import {
  cancelQuantityRun,
  canRetryQuantityRun,
  correctQuantityRecord,
  isActiveQuantityRun,
  fetchQuantityRunLogs,
  quantityLogStatus,
  retryQuantityRun,
} from '@/features/main/drawing-quality/fetchQuantityRunLogs'
import { finishDrawingQualityStatus, startDrawingQualityStatus } from '@/features/main/drawing-quality/drawingQualityStatus'
import { watchDrawingQuantityState } from '@/features/main/drawing-quality/drawingQualityWatch'
import DrawingQuantityRulesDialog from '@/features/main/drawing-quality/DrawingQuantityRulesDialog.vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  testDate: { type: String, default: '' },
})

const emit = defineEmits(['close'])

const rows = ref([])
const retrying = ref({})
const retryErrors = ref({})
const rulesOpen = ref(false)
const answers = ref({})
const saving = ref({})
const answerErrors = ref({})
const learned = ref({})

const issueId = (row, issue) => `${row.id}:${issue.key}`

async function cancel(row) {
  if (retrying.value[row.id] || !window.confirm(`도번 ${row.drawing_no || '-'} 수량파악을 취소할까요?`)) return
  retrying.value = { ...retrying.value, [row.id]: true }
  retryErrors.value = { ...retryErrors.value, [row.id]: '' }
  const result = await cancelQuantityRun(row.id)
  retrying.value = { ...retrying.value, [row.id]: false }
  if (!result.ok) {
    retryErrors.value = { ...retryErrors.value, [row.id]: result.message }
    return
  }
  await load()
}

async function saveAnswer(row, issue) {
  const id = issueId(row, issue)
  const answer = String(answers.value[id] ?? '').trim()
  if (!answer || saving.value[id]) return
  saving.value = { ...saving.value, [id]: true }
  answerErrors.value = { ...answerErrors.value, [id]: '' }
  const result = await correctQuantityRecord({ runId: row.id, recordKey: issue.key, answer })
  saving.value = { ...saving.value, [id]: false }
  if (!result.ok) {
    answerErrors.value = { ...answerErrors.value, [id]: result.message }
    return
  }
  learned.value = { ...learned.value, [id]: result.rule }
  answers.value = { ...answers.value, [id]: '' }
  await load()
}

async function load() {
  try {
    rows.value = await fetchQuantityRunLogs(props.testDate)
  } catch {
    rows.value = []
  }
}

watch(
  () => [props.open, props.testDate],
  async ([open]) => {
    if (!open) return
    rows.value = []
    retryErrors.value = {}
    await load()
  },
)

function watchRetried(row) {
  if (!row.product_list_id || !row.drawing_pdf_id) return
  const statusId = startDrawingQualityStatus({
    productListId: Number(row.product_list_id),
    drawingNo: row.drawing_no,
    group: '',
  })
  void watchDrawingQuantityState(Number(row.drawing_pdf_id)).then((state) => {
    if (state === 'done' || state === 'review') finishDrawingQualityStatus(statusId, state)
    else if (state !== 'running') finishDrawingQualityStatus(statusId, 'failed')
    if (props.open) void load()
  })
}

async function retry(row) {
  if (retrying.value[row.id]) return
  retrying.value = { ...retrying.value, [row.id]: true }
  retryErrors.value = { ...retryErrors.value, [row.id]: '' }
  const result = await retryQuantityRun(row.id)
  retrying.value = { ...retrying.value, [row.id]: false }
  if (!result.ok) {
    retryErrors.value = { ...retryErrors.value, [row.id]: result.message }
    return
  }
  watchRetried(row)
  await load()
}

function statusClass(state) {
  if (state === 'held') return 'text-amber-700'
  if (state === 'failed') return 'text-red-600'
  if (state === 'done' || state === 'review') return 'text-emerald-700'
  return 'text-sky-700'
}
</script>

<template>
  <div v-if="open" class="log-overlay" @click.self="emit('close')">
    <div class="log-box">
      <div class="log-head">
        <p class="log-title">수량파악</p>
        <div class="log-head-actions">
          <button type="button" class="log-rules" @click="rulesOpen = true">판독 규칙</button>
          <button type="button" class="log-close" @click="emit('close')">닫기</button>
        </div>
      </div>
      <div class="log-scroll">
        <p v-if="rows.length === 0" class="log-empty">없음</p>
        <div v-else class="log-list">
          <div class="log-row log-columns">
            <span>도번</span>
            <span>회사명</span>
            <span>현장명</span>
            <span>구역명</span>
            <span>상태</span>
            <span></span>
          </div>
          <article v-for="row in rows" :key="row.id" class="log-item">
            <div class="log-row">
              <span class="log-no">{{ row.drawing_no }}</span>
              <span>{{ row.company }}</span>
              <span>{{ row.place }}</span>
              <span>{{ row.area }}</span>
              <span class="log-status" :class="statusClass(row.state)">{{ quantityLogStatus(row.state) }}</span>
              <span>
                <button
                  v-if="canRetryQuantityRun(row.state)"
                  type="button"
                  class="log-retry"
                  :disabled="retrying[row.id]"
                  @click="retry(row)"
                >
                  {{ retrying[row.id] ? '요청중' : '재확인' }}
                </button>
                <button
                  v-else-if="isActiveQuantityRun(row.state)"
                  type="button"
                  class="log-retry log-cancel"
                  :disabled="retrying[row.id]"
                  @click="cancel(row)"
                >
                  {{ retrying[row.id] ? '요청중' : '취소' }}
                </button>
              </span>
            </div>
            <ul v-if="row.issues?.length" class="log-issues">
              <li v-for="issue in row.issues" :key="issue.key" class="log-issue">
                <p class="log-issue-text">{{ issue.text }}</p>
                <p v-if="issue.answer" class="log-answer">정답 {{ issue.answer }}</p>
                <p v-if="learned[issueId(row, issue)]" class="log-learned">학습 {{ learned[issueId(row, issue)] }}</p>
                <form
                  v-else-if="issue.editable && !issue.answer"
                  class="log-answer-form"
                  @submit.prevent="saveAnswer(row, issue)"
                >
                  <input
                    v-model="answers[issueId(row, issue)]"
                    class="log-answer-input"
                    placeholder="정답"
                    :disabled="saving[issueId(row, issue)]"
                  />
                  <button
                    type="submit"
                    class="log-answer-save"
                    :disabled="saving[issueId(row, issue)] || !String(answers[issueId(row, issue)] ?? '').trim()"
                  >
                    {{ saving[issueId(row, issue)] ? '반영중' : '입력' }}
                  </button>
                </form>
                <p v-if="answerErrors[issueId(row, issue)]" class="log-answer-error">{{ answerErrors[issueId(row, issue)] }}</p>
              </li>
            </ul>
            <p v-else-if="row.result_message" class="log-reason">{{ row.result_message }}</p>
            <p v-if="retryErrors[row.id]" class="log-reason text-red-600">{{ retryErrors[row.id] }}</p>
          </article>
        </div>
      </div>
    </div>
    <DrawingQuantityRulesDialog
      :open="rulesOpen"
      @close="rulesOpen = false"
    />
  </div>
</template>

<style scoped>
.log-overlay {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(15, 23, 42, 0.5);
  padding: 16px;
}

.log-box {
  display: flex;
  width: min(1120px, 100%);
  max-height: min(80vh, 760px);
  flex-direction: column;
  padding: 24px;
  border: 1px solid #e2e8f0;
  border-radius: 16px;
  background: #fff;
  box-shadow: 0 20px 48px rgba(15, 23, 42, 0.18);
}

.log-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.log-title {
  margin: 0;
  font-size: 15px;
  font-weight: 800;
  color: #0f172a;
}

.log-close {
  padding: 0;
  border: none;
  background: transparent;
  color: #94a3b8;
  font-size: 12px;
  cursor: pointer;
}

.log-scroll {
  min-height: 0;
  margin-top: 14px;
  overflow: auto;
}

.log-columns,
.log-row {
  display: grid;
  grid-template-columns: 88px 148px minmax(200px, 1.5fr) minmax(160px, 1fr) 52px 72px;
  column-gap: 16px;
  align-items: start;
}

.log-columns {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 0 2px 8px;
  background: #fff;
  color: #64748b;
  font-size: 12px;
  font-weight: 700;
}

.log-item {
  padding: 10px 2px;
  border-top: 1px solid #e2e8f0;
}

.log-row {
  color: #0f172a;
  font-size: 13px;
  font-weight: 700;
}

.log-no,
.log-status {
  white-space: nowrap;
}

.log-status {
  font-weight: 800;
}

.log-retry {
  height: 26px;
  padding: 0 10px;
  border: 1px solid #fdba74;
  border-radius: 8px;
  background: #fff7ed;
  color: #c2410c;
  font-size: 12px;
  font-weight: 800;
  white-space: nowrap;
  cursor: pointer;
}

.log-retry.log-cancel {
  border-color: #fca5a5;
  background: #fef2f2;
  color: #b91c1c;
}

.log-retry.log-cancel:hover {
  background: #fee2e2;
}

.log-retry:hover {
  background: #ffedd5;
}

.log-retry:disabled {
  cursor: default;
  opacity: 0.6;
}

.log-head-actions { display: flex; align-items: center; gap: 14px; }
.log-rules {
  height: 30px;
  padding: 0 12px;
  border: none;
  border-radius: 8px;
  background: #ea580c;
  color: #fff;
  font-size: 12px;
  font-weight: 800;
  cursor: pointer;
}
.log-issues { margin: 6px 0 2px 104px; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 8px; }
.log-issue { padding: 8px 10px; border-radius: 10px; background: #f8fafc; }
.log-issue-text { margin: 0; color: #334155; font-size: 13px; font-weight: 600; line-height: 1.5; }
.log-answer { margin: 4px 0 0; color: #047857; font-size: 13px; font-weight: 800; }
.log-learned { margin: 4px 0 0; color: #c2410c; font-size: 12px; font-weight: 700; }
.log-answer-form { display: flex; gap: 6px; margin-top: 6px; }
.log-answer-input {
  flex: 1;
  min-width: 0;
  height: 30px;
  padding: 0 10px;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  background: #fff;
  font-size: 13px;
}
.log-answer-input:focus { outline: none; border-color: #fb923c; box-shadow: 0 0 0 3px #ffedd5; }
.log-answer-save {
  height: 30px;
  padding: 0 14px;
  border: none;
  border-radius: 8px;
  background: #0f766e;
  color: #fff;
  font-size: 12px;
  font-weight: 800;
  cursor: pointer;
}
.log-answer-save:disabled { opacity: 0.5; cursor: default; }
.log-answer-error { margin: 4px 0 0; color: #dc2626; font-size: 12px; font-weight: 700; }
.log-reason {
  margin: 6px 0 2px 104px;
  color: #334155;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.55;
  white-space: pre-line;
}

.log-empty {
  margin: 0;
  color: #94a3b8;
  font-size: 13px;
  font-weight: 700;
  text-align: center;
}
</style>
