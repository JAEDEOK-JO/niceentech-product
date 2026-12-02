<script setup>
import { computed, onUnmounted, ref, watch } from 'vue'
import {
  cancelQuantityRun,
  completePlanQuantity,
  correctQuantityRecord,
  fetchPlanQuantity,
  quantityLogStatus,
  recheckPlanQuantity,
} from '@/features/main/drawing-quality/fetchQuantityRunLogs'

const props = defineProps({
  row: { type: Object, default: null },
})

const emit = defineEmits(['close', 'changed', 'open-drawing'])

const runs = ref([])
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const answers = ref({})
const saving = ref({})
const answerErrors = ref({})
let pollTimer = null

const active = computed(() => runs.value.some((run) => run.active))
const failed = computed(() => runs.value.some((run) => run.failed))
const missingQuality = computed(() =>
  runs.value.some((run) => !run.active && !run.failed && ['done', 'review'].includes(run.state) && !run.inQualityList),
)

const summary = computed(() => {
  if (runs.value.length === 0) return { text: '기록 없음', tone: 'pq-chip--none' }
  if (active.value) return { text: '파악중', tone: 'pq-chip--running' }
  if (failed.value) return { text: '실패', tone: 'pq-chip--failed' }
  return { text: '완료', tone: 'pq-chip--done' }
})

function runTone(run) {
  if (run.active) return 'pq-state--running'
  if (run.failed) return 'pq-state--failed'
  if (run.state === 'held') return 'pq-state--held'
  return 'pq-state--done'
}

function runStatus(run) {
  if (run.failed) return '실패'
  return quantityLogStatus(run.state)
}

async function load() {
  if (!props.row?.id) return
  try {
    runs.value = await fetchPlanQuantity(props.row.id)
  } catch {
    runs.value = []
    error.value = '조회 실패'
  }
}

function stopPolling() {
  if (pollTimer) window.clearInterval(pollTimer)
  pollTimer = null
}

function startPolling() {
  stopPolling()
  pollTimer = window.setInterval(async () => {
    if (!active.value) return
    await load()
    if (!active.value) emit('changed')
  }, 15_000)
}

watch(
  () => props.row?.id,
  async (id) => {
    runs.value = []
    error.value = ''
    answers.value = {}
    answerErrors.value = {}
    stopPolling()
    if (!id) return
    loading.value = true
    await load()
    loading.value = false
    startPolling()
  },
  { immediate: true },
)

onUnmounted(stopPolling)

async function run(action) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  const result = await action()
  busy.value = false
  if (!result.ok) {
    error.value = result.message
    return
  }
  await load()
  emit('changed')
}

const recheck = () => run(() => recheckPlanQuantity(props.row.id))
const complete = () => run(() => completePlanQuantity(props.row.id))

async function cancel() {
  if (!window.confirm('수량파악을 취소할까요?')) return
  await run(async () => {
    const targets = runs.value.filter((item) => item.active)
    const results = await Promise.all(targets.map((item) => cancelQuantityRun(item.id)))
    return results.find((result) => !result.ok) ?? { ok: true }
  })
}

const issueId = (item, issue) => `${item.id}:${issue.key}`

async function saveAnswer(item, issue) {
  const id = issueId(item, issue)
  const answer = String(answers.value[id] ?? '').trim()
  if (!answer || saving.value[id]) return
  saving.value = { ...saving.value, [id]: true }
  answerErrors.value = { ...answerErrors.value, [id]: '' }
  const result = await correctQuantityRecord({ runId: item.id, recordKey: issue.key, answer })
  saving.value = { ...saving.value, [id]: false }
  if (!result.ok) {
    answerErrors.value = { ...answerErrors.value, [id]: result.message }
    return
  }
  answers.value = { ...answers.value, [id]: '' }
  await load()
  emit('changed')
}
</script>

<template>
  <div v-if="row" class="pq-overlay">
    <div class="pq-box">
      <div class="pq-head">
        <div class="pq-title">
          <p class="pq-no">도번 {{ row.initial || '-' }}</p>
          <p class="pq-site">{{ [row.company, row.place, row.area].filter(Boolean).join(' ') }}</p>
        </div>
        <button type="button" class="pq-close" @click="emit('close')">닫기</button>
      </div>

      <div class="pq-summary">
        <span class="pq-chip" :class="summary.tone">수량파악 {{ summary.text }}</span>
        <span v-if="missingQuality" class="pq-chip pq-chip--missing">검수리스트 없음</span>
      </div>

      <div class="pq-actions">
        <button v-if="active" type="button" class="pq-btn pq-btn--red" :disabled="busy" @click="cancel">취소</button>
        <button v-else type="button" class="pq-btn pq-btn--sky" :disabled="busy" @click="recheck">수량 재확인</button>
        <button v-if="failed && !active" type="button" class="pq-btn pq-btn--green" :disabled="busy" @click="complete">완료처리</button>
        <button type="button" class="pq-btn pq-btn--slate" @click="emit('open-drawing', row)">도면</button>
      </div>
      <p v-if="error" class="pq-error">{{ error }}</p>

      <div class="pq-runs">
        <p v-if="loading" class="pq-empty">조회 중</p>
        <p v-else-if="runs.length === 0" class="pq-empty">수량파악 기록 없음</p>
        <article v-for="item in runs" :key="item.id" class="pq-run">
          <div class="pq-run-head">
            <span class="pq-file">{{ item.file_name || '도면' }}</span>
            <span class="pq-state" :class="runTone(item)">{{ runStatus(item) }}</span>
          </div>
          <ul v-if="item.issues.length" class="pq-issues">
            <li v-for="issue in item.issues" :key="issue.key" class="pq-issue">
              <p class="pq-issue-text">{{ issue.text }}</p>
              <p v-if="issue.answer" class="pq-answer">정답 {{ issue.answer }}</p>
              <form v-else-if="issue.editable" class="pq-answer-form" @submit.prevent="saveAnswer(item, issue)">
                <input
                  v-model="answers[issueId(item, issue)]"
                  class="pq-answer-input"
                  placeholder="정답"
                  :disabled="saving[issueId(item, issue)]"
                />
                <button
                  type="submit"
                  class="pq-answer-save"
                  :disabled="saving[issueId(item, issue)] || !String(answers[issueId(item, issue)] ?? '').trim()"
                >
                  {{ saving[issueId(item, issue)] ? '반영중' : '입력' }}
                </button>
              </form>
              <p v-if="answerErrors[issueId(item, issue)]" class="pq-error">{{ answerErrors[issueId(item, issue)] }}</p>
            </li>
          </ul>
          <p v-else-if="item.result_message" class="pq-message">{{ item.result_message }}</p>
        </article>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pq-overlay {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(15, 23, 42, 0.55);
}
.pq-box {
  display: flex;
  width: min(640px, 100%);
  max-height: min(86vh, 820px);
  flex-direction: column;
  padding: 22px;
  border-radius: 16px;
  background: #fff;
  box-shadow: 0 20px 48px rgba(15, 23, 42, 0.2);
}
.pq-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.pq-title { min-width: 0; }
.pq-no { margin: 0; font-size: 16px; font-weight: 900; color: #0f172a; }
.pq-site { margin: 4px 0 0; font-size: 13px; font-weight: 600; color: #475569; }
.pq-close { border: none; background: transparent; color: #64748b; font-size: 13px; font-weight: 700; cursor: pointer; }
.pq-summary { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 14px; }
.pq-chip { padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 800; }
.pq-chip--none { background: #f1f5f9; color: #475569; }
.pq-chip--running { background: #e0f2fe; color: #0369a1; }
.pq-chip--failed { background: #fecaca; color: #991b1b; }
.pq-chip--done { background: #fef08a; color: #713f12; }
.pq-chip--missing { background: #fed7aa; color: #9a3412; }
.pq-actions { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 8px; margin-top: 14px; }
.pq-btn {
  height: 40px;
  border: 1px solid transparent;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 800;
  cursor: pointer;
}
.pq-btn:disabled { opacity: 0.55; cursor: default; }
.pq-btn--sky { background: #e0f2fe; border-color: #7dd3fc; color: #0369a1; }
.pq-btn--red { background: #fee2e2; border-color: #fca5a5; color: #b91c1c; }
.pq-btn--green { background: #dcfce7; border-color: #bbf7d0; color: #166534; }
.pq-btn--slate { background: #f1f5f9; border-color: #cbd5e1; color: #334155; }
.pq-error { margin: 8px 0 0; color: #dc2626; font-size: 12px; font-weight: 700; }
.pq-runs { min-height: 0; margin-top: 14px; overflow-y: auto; border-top: 1px solid #e2e8f0; }
.pq-empty { margin: 0; padding: 18px 0; color: #94a3b8; font-size: 13px; text-align: center; }
.pq-run { padding: 12px 0; border-bottom: 1px solid #f1f5f9; }
.pq-run-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.pq-file { min-width: 0; color: #0f172a; font-size: 13px; font-weight: 700; word-break: break-all; }
.pq-state { flex-shrink: 0; padding: 2px 8px; border-radius: 6px; font-size: 12px; font-weight: 800; }
.pq-state--running { background: #e0f2fe; color: #0369a1; }
.pq-state--failed { background: #fee2e2; color: #b91c1c; }
.pq-state--held { background: #fef3c7; color: #92400e; }
.pq-state--done { background: #dcfce7; color: #166534; }
.pq-message { margin: 6px 0 0; color: #334155; font-size: 13px; line-height: 1.5; white-space: pre-line; }
.pq-issues { display: flex; flex-direction: column; gap: 8px; margin: 8px 0 0; padding: 0; list-style: none; }
.pq-issue { padding: 8px 10px; border-radius: 10px; background: #f8fafc; }
.pq-issue-text { margin: 0; color: #334155; font-size: 13px; font-weight: 600; line-height: 1.5; }
.pq-answer { margin: 4px 0 0; color: #047857; font-size: 13px; font-weight: 800; }
.pq-answer-form { display: flex; gap: 6px; margin-top: 6px; }
.pq-answer-input { flex: 1; min-width: 0; height: 30px; padding: 0 10px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 13px; }
.pq-answer-save {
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
.pq-answer-save:disabled { opacity: 0.5; cursor: default; }
</style>
