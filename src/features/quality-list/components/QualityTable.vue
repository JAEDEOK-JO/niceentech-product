<script setup lang="ts">
import { ref, watch } from 'vue'
import { useQualityQuantityRuns } from '../composables/useQualityQuantityRuns'
import { useQualityRowReorder } from '../composables/useQualityRowReorder'
import type { QualityCountField } from '../services/quality.service'
import type { QualityListRow, QualityLotInfo } from '../types/quality'
import { QUALITY_COUNT_COLUMNS, type QualityCountColumn } from '../utils/countColumns'
import { isEditedLotEnd } from '../utils/lotEnd'
import { manualExpansionLabel, type ManualExpansionInput } from '../utils/manualExpansion'
import { formatLotEnd } from '../utils/print/format'
import QualityCancelCountDialog from './QualityCancelCountDialog.vue'
import QualityCountCell from './QualityCountCell.vue'
import QualityDrawingDialog from './QualityDrawingDialog.vue'
import QualityExpansionRoundDialog from './QualityExpansionRoundDialog.vue'
import QualityLotEndDialog from './QualityLotEndDialog.vue'

const props = defineProps<{
  items: QualityListRow[]
  loading?: boolean
  showAllRecords?: boolean
  canReorder?: boolean
  mergedIds?: Set<number>
}>()

function formatShortDate(testDate: string): string {
  // "2026년 01월 03일" → "(26년01월03일)"
  const compact = testDate.replace(/\s/g, '')
  return compact.length >= 2 ? `(${compact.slice(2)})` : ''
}

const emit = defineEmits<{
  edit: [item: QualityListRow]
  delete: [item: QualityListRow]
  notification: [item: QualityListRow]
  stamp: [item: QualityListRow]
  updateCancel: [item: QualityListRow, field: QualityCountField, value: number]
  toggleReturn: [item: QualityListRow, field: QualityCountField, value: boolean]
  updateRange: [item: QualityListRow, lotStart: number]
  updateLotEnd: [item: QualityListRow, lotEnd: number]
  assignExpansion: [item: QualityListRow, payload: { round: string; lot: QualityLotInfo | null }]
  saveManual: [item: QualityListRow, payload: ManualExpansionInput]
  reorder: [items: QualityListRow[]]
  transfer: [item: QualityListRow]
  undoMerge: [item: QualityListRow]
  refresh: []
}>()

const quantityRuns = useQualityQuantityRuns({
  getIds: () => props.items.map((item) => item.id),
  onFinished: () => emit('refresh'),
})
const drawingItem = ref<QualityListRow | null>(null)
const quantityRetryError = ref('')
const quantityRetryBusy = ref(false)

async function completeQuantity(item: QualityListRow) {
  if (quantityRetryBusy.value) return
  quantityRetryBusy.value = true
  quantityRetryError.value = ''
  const result = await quantityRuns.complete(item.id)
  quantityRetryBusy.value = false
  if (!result.ok) {
    quantityRetryError.value = result.message
    return
  }
  closeMenuDialog()
}

async function retryQuantity(item: QualityListRow) {
  if (quantityRetryBusy.value) return
  quantityRetryBusy.value = true
  quantityRetryError.value = ''
  const result = await quantityRuns.retry(item.id)
  quantityRetryBusy.value = false
  if (!result.ok) {
    quantityRetryError.value = result.message
    return
  }
  closeMenuDialog()
}

const {
  displayItems,
  draggingId,
  isReordering,
  onHandlePointerDown,
  onHandlePointerMove,
  onHandlePointerUp,
  consumeClickSuppression,
} = useQualityRowReorder({
  getItems: () => props.items,
  enabled: () => Boolean(props.canReorder) && !props.loading,
  onReorder: (next) => emit('reorder', next),
})

const rangeInputs = ref<Record<number, string>>({})
const expandedCards = ref<Record<number, boolean>>({})

watch(
  () => props.items,
  (items) => {
    const currentIds = new Set(items.map((item) => item.id))
    const next: Record<number, string> = {}
    for (const item of items) {
      const existing = rangeInputs.value[item.id]
      next[item.id] = existing !== undefined ? existing : String(item.lotNumStartH ?? '')
    }
    for (const id of Object.keys(rangeInputs.value)) {
      if (!currentIds.has(Number(id))) continue
    }
    rangeInputs.value = next
  },
  { immediate: true },
)

function saveRange(item: QualityListRow) {
  const val = Number.parseInt(rangeInputs.value[item.id] ?? '', 10)
  emit('updateRange', item, Number.isFinite(val) ? val : 0)
}

const menuDialogItem = ref<QualityListRow | null>(null)
function openMenuDialog(item: QualityListRow) {
  quantityRetryError.value = ''
  menuDialogItem.value = item
}
function closeMenuDialog() { menuDialogItem.value = null }

const lotEndItem = ref<QualityListRow | null>(null)
function openLotEndDialog(item: QualityListRow) {
  lotEndItem.value = item
}
function saveLotEnd(value: number) {
  const item = lotEndItem.value
  if (!item) return
  emit('updateLotEnd', item, value)
  lotEndItem.value = null
}

const roundItem = ref<QualityListRow | null>(null)
function openRoundDialog(item: QualityListRow) {
  if (isReordering.value || consumeClickSuppression()) return
  roundItem.value = item
}
function assignRound(payload: { round: string; lot: QualityLotInfo | null }) {
  const item = roundItem.value
  if (!item) return
  emit('assignExpansion', item, payload)
  roundItem.value = null
}

function saveManual(payload: ManualExpansionInput) {
  const item = roundItem.value
  if (!item) return
  emit('saveManual', item, payload)
}

function toggleCard(item: QualityListRow) {
  if (isReordering.value || consumeClickSuppression()) return
  expandedCards.value = {
    ...expandedCards.value,
    [item.id]: !expandedCards.value[item.id],
  }
}

function isCardExpanded(item: QualityListRow) {
  return Boolean(expandedCards.value[item.id])
}

function lotRoundClass(round: string) {
  if (round === '1차') return 'round-1'
  if (round === '2차') return 'round-2'
  if (round === '3차') return 'round-3'
  if (round === '4차') return 'round-4'
  return ''
}

const countCols: QualityCountColumn[] = QUALITY_COUNT_COLUMNS

const cancelDialog = ref<{
  item: QualityListRow
  column: QualityCountColumn
} | null>(null)

function openCancelDialog(item: QualityListRow, column: QualityCountColumn) {
  cancelDialog.value = { item, column }
}

function closeCancelDialog() {
  cancelDialog.value = null
}

function saveCancelCount(value: number) {
  const current = cancelDialog.value
  if (!current) return
  emit('updateCancel', current.item, current.column.field, value)
  closeCancelDialog()
}

const mobileCountRows: QualityCountColumn[][] = [
  countCols.filter((col) => ['a32', 'a40', 'a50', 'a65'].includes(col.field)),
  countCols.filter((col) => ['m65', 'm80', 'm100', 'm125', 'm150', 'm200'].includes(col.field)),
]
</script>

<template>
  <section class="qt-wrap">
    <div v-if="loading" class="qt-empty">로딩 중...</div>
    <div v-else-if="items.length === 0" class="qt-empty">검수리스트가 없습니다.</div>
    <div v-else class="qt-list" :class="{ 'qt-list--reordering': isReordering }">
      <div class="qt-mobile-cards" data-quality-reorder-list>
        <article
          v-for="(item, index) in displayItems"
          :key="item.id"
          class="qt-card"
          :class="{
            'qt-card--open': isCardExpanded(item),
            'qt-card--dragging': draggingId === item.id,
          }"
          :data-quality-row-id="item.id"
          @click="toggleCard(item)"
        >
          <div class="qt-card-head">
            <div class="qt-card-title">
              <span
                class="qt-card-index"
                :class="{ 'qt-n--ready': canReorder }"
                @pointerdown="onHandlePointerDown($event, item)"
                @pointermove="onHandlePointerMove"
                @pointerup="onHandlePointerUp"
                @pointercancel="onHandlePointerUp"
                @click.stop
                @contextmenu.prevent
              >No. {{ index + 1 }}</span>
              <strong @click.stop="emit('transfer', item)">{{ item.company }} {{ item.place }}</strong>
              <span v-if="item.area">{{ item.area }}</span>
              <span v-if="showAllRecords && item.testDate" class="qt-card-date">{{ formatShortDate(item.testDate) }}</span>
            </div>
          </div>

          <div class="qt-card-meta">
            <span>도번 {{ item.initial || '-' }}</span>
            <span>합계 {{ item.totalH || 0 }}</span>
          </div>

          <div class="qt-card-lot lot-stack" :class="lotRoundClass(item.lotRound)" @click.stop="openRoundDialog(item)">
            <div class="lot-inner">
              <span class="qt-card-lot-name">{{ item.lotNameH || '-' }}</span>
              <span class="qt-card-lot-num">({{ item.lotNumH ? String(item.lotNumH).slice(-3) : '---' }})</span>
              <span class="qt-card-lot-start">{{ rangeInputs[item.id] || 0 }}</span>
              <button type="button" class="lot-end" @click.stop="openLotEndDialog(item)">
                ~ <span :class="{ 'lot-end-num--edited': isEditedLotEnd(item) }">{{ formatLotEnd(item.lotNumEndH) }}</span>
              </button>
            </div>
            <span v-if="manualExpansionLabel(item)" class="lot-manual">{{ manualExpansionLabel(item) }}</span>
          </div>

          <div class="qt-card-toggle">
            <span>수량정보</span>
            <svg viewBox="0 0 24 24" class="qt-card-chevron" fill="none" stroke="currentColor" stroke-width="2">
              <path d="m6 9 6 6 6-6" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </div>

          <div class="qt-card-counts">
            <div v-for="(row, rowIndex) in mobileCountRows" :key="rowIndex" class="qt-card-count-row">
              <QualityCountCell
                v-for="col in row"
                :key="col.field"
                :item="item"
                :column="col"
                variant="card"
                @open-cancel="openCancelDialog(item, col)"
                @toggle-return="emit('toggleReturn', item, col.field, $event)"
              />
            </div>
          </div>
        </article>
      </div>

      <div class="qt-scroll">
        <table class="qt">
        <colgroup>
          <col class="col-n" />
          <col class="col-initial" />
          <col class="col-place" />
          <col class="col-lot" />
          <col v-for="col in countCols" :key="col.field" class="col-count" />
          <col class="col-total" />
          <col class="col-menu" />
        </colgroup>
        <thead>
          <tr>
            <th class="th-base">N</th>
            <th class="th-base">도번</th>
            <th class="th-base">현장명</th>
            <th class="th-base">확관</th>
            <th v-for="col in countCols" :key="col.field" :class="col.metric ? 'th-metric' : 'th-inch'">{{ col.label }}</th>
            <th class="th-base">합계</th>
            <th class="th-base">메뉴</th>
          </tr>
        </thead>
        <tbody data-quality-reorder-list>
          <tr
            v-for="(item, index) in displayItems"
            :key="item.id"
            :class="{ 'qt-row--dragging': draggingId === item.id }"
            :data-quality-row-id="item.id"
          >
            <td
              class="td-center td-n"
              :class="{ 'qt-n--ready': canReorder }"
              @pointerdown="onHandlePointerDown($event, item)"
              @pointermove="onHandlePointerMove"
              @pointerup="onHandlePointerUp"
              @pointercancel="onHandlePointerUp"
              @contextmenu.prevent
            >{{ index + 1 }}</td>
            <td class="td-center td-initial" :title="item.initial || ''">
              <span class="td-initial-text">{{ item.initial }}</span>
            </td>
            <td
              class="td-center td-place"
              :class="{ 'td-place--failed': quantityRuns.isFailed(item.id) && !quantityRuns.isRunning(item.id) }"
              @click="emit('transfer', item)"
            >
              {{ item.company }} {{ item.place }}{{ item.area ? ' ' + item.area : '' }}
              <span v-if="showAllRecords && item.testDate" class="place-date">{{ formatShortDate(item.testDate) }}</span>
              <span v-if="quantityRuns.isRunning(item.id)" class="place-running"><span class="place-running-dot" />수량파악중</span>
            </td>
            <td class="td-lot">
              <div class="lot-stack" :class="lotRoundClass(item.lotRound)" @click="openRoundDialog(item)">
                <div class="lot-inner">
                  <span class="lot-num">({{ item.lotNumH ? String(item.lotNumH).slice(-3) : '---' }})</span>
                  <span class="lot-name">{{ item.lotNameH || '-' }}</span>
                  <input
                    v-model="rangeInputs[item.id]"
                    type="number"
                    inputmode="numeric"
                    min="0"
                    class="lot-input"
                    @click.stop
                    @keydown.enter="saveRange(item)"
                    @keydown="(e) => ['e','E','+','-','.'].includes(e.key) && e.preventDefault()"
                  />
                  <button type="button" class="lot-end" @click.stop="openLotEndDialog(item)">
                    ~ <span :class="{ 'lot-end-num--edited': isEditedLotEnd(item) }">{{ formatLotEnd(item.lotNumEndH) }}</span>
                  </button>
                </div>
                <span v-if="manualExpansionLabel(item)" class="lot-manual">{{ manualExpansionLabel(item) }}</span>
              </div>
            </td>
            <td
              v-for="col in countCols"
              :key="col.field"
              class="td-center td-count"
              :class="[
                col.metric ? 'td-count--metric' : 'td-count--inch',
                { 'td-count--return': item[col.returnKey] },
              ]"
            >
              <QualityCountCell
                v-if="(item[col.cancelKey] as number) > 0 || (item[col.valueKey] as number) > 0 || item[col.returnKey]"
                :item="item"
                :column="col"
                variant="table"
                @open-cancel="openCancelDialog(item, col)"
                @toggle-return="emit('toggleReturn', item, col.field, $event)"
              />
              <span v-else class="count-empty" />
            </td>
            <td class="td-center td-total">{{ item.totalH || '' }}</td>
            <td class="td-center" :class="{ 'td-menu--done': item.noticeDownloaded }">
              <button
                type="button"
                class="menu-txt-btn"
                :class="{ 'menu-txt-btn--done': item.noticeDownloaded }"
                @click="openMenuDialog(item)"
              >메뉴</button>
            </td>
          </tr>
        </tbody>
        </table>
      </div>
    </div>

    <QualityExpansionRoundDialog
      :item="roundItem"
      @close="roundItem = null"
      @assign="assignRound"
      @save-manual="saveManual"
    />

    <QualityLotEndDialog
      v-if="lotEndItem"
      :value="lotEndItem.lotNumEndH"
      @close="lotEndItem = null"
      @save="saveLotEnd"
    />

    <QualityCancelCountDialog
      v-if="cancelDialog"
      :label="cancelDialog.column.label"
      :value="Number(cancelDialog.item[cancelDialog.column.cancelKey] ?? 0)"
      :max="Number(cancelDialog.item[cancelDialog.column.valueKey] ?? 0)"
      @close="closeCancelDialog"
      @save="saveCancelCount"
    />

    <QualityDrawingDialog :item="drawingItem" @close="drawingItem = null" />

    <!-- 메뉴 다이얼로그 -->
    <div v-if="menuDialogItem" class="dialog-overlay" @click.self="closeMenuDialog">
      <div class="dialog-box">
        <div class="dialog-header">
          <div>
            <p class="dialog-company">{{ menuDialogItem.company }} {{ menuDialogItem.place }}</p>
            <p v-if="menuDialogItem.area" class="dialog-area">{{ menuDialogItem.area }}</p>
          </div>
          <button type="button" class="dialog-close" @click="closeMenuDialog">닫기</button>
        </div>
        <div class="dialog-actions">
          <button type="button" class="da-btn da-btn--blue" @click="emit('edit', menuDialogItem); closeMenuDialog()">수정</button>
          <button type="button" class="da-btn da-btn--teal" @click="emit('notification', menuDialogItem); closeMenuDialog()">통보서</button>
          <button type="button" class="da-btn da-btn--purple" @click="emit('stamp', menuDialogItem); closeMenuDialog()">증지</button>
          <button type="button" class="da-btn da-btn--slate" @click="drawingItem = menuDialogItem; closeMenuDialog()">도면</button>
          <button
            v-if="mergedIds?.has(menuDialogItem.id)"
            type="button"
            class="da-btn da-btn--amber"
            @click="emit('undoMerge', menuDialogItem); closeMenuDialog()"
          >
            합치기 취소
          </button>
          <button
            type="button"
            class="da-btn da-btn--sky"
            :disabled="quantityRuns.isRunning(menuDialogItem.id) || quantityRetryBusy"
            @click="retryQuantity(menuDialogItem)"
          >
            {{ quantityRuns.isRunning(menuDialogItem.id) ? '확인중' : '수량 재확인' }}
          </button>
          <button
            v-if="quantityRuns.isFailed(menuDialogItem.id) && !quantityRuns.isRunning(menuDialogItem.id)"
            type="button"
            class="da-btn da-btn--green"
            :disabled="quantityRetryBusy"
            @click="completeQuantity(menuDialogItem)"
          >
            완료처리
          </button>
          <button type="button" class="da-btn da-btn--danger" @click="emit('delete', menuDialogItem); closeMenuDialog()">삭제</button>
        </div>
        <p v-if="quantityRetryError" class="dialog-error">{{ quantityRetryError }}</p>
      </div>
    </div>
  </section>
</template>

<style scoped>
/* ── 레이아웃 ── */
.qt-wrap {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  gap: 10px;
}

.qt-empty {
  padding: 56px 24px;
  text-align: center;
  color: #94a3b8;
  font-size: 14px;
}

.qt-list {
  min-width: 0;
  min-height: 0;
  flex: 1;
}

.td-n {
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}

.qt-n--ready {
  cursor: grab;
  touch-action: none;
}

.qt-row--dragging {
  opacity: 0.55;
  background: #eff6ff;
}

.qt-list--reordering :is(input, button) {
  pointer-events: none;
}

.qt-row--dragging .td-n {
  cursor: grabbing;
}

.qt-mobile-cards {
  display: none;
}

.qt-scroll {
  overflow: auto;
  height: 100%;
}

/* ── 테이블 ── */
.qt {
  width: 100%;
  min-width: 900px;
  table-layout: fixed;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 14px;
  background: #fff;
}

/* colgroup widths — table-layout:fixed 이므로 비율대로 적용됨 */
.col-n       { width: 32px;  }
.col-initial { width: 41px;  }
.col-place   { width: 218px; }
.col-lot     { width: 140px; }
.col-count   { width: 37px;  }
.col-total   { width: 41px;  }
.col-menu    { width: 22px;  }

.qt th, .qt td {
  border-right: 1px solid #94a3b8;
  border-bottom: 1px solid #94a3b8;
  padding: 0;
  vertical-align: middle;
  text-align: center;
}

.qt th:first-child, .qt td:first-child {
  border-left: 1px solid #94a3b8;
}

/* 헤더 공통 */
.qt thead th {
  position: sticky;
  top: 0;
  z-index: 10;
  color: #1e3a8a;
  font-weight: 700;
  font-size: 14px;
  height: 40px;
  padding: 0 4px;
  white-space: nowrap;
  border-top: 1px solid #94a3b8;
  border-right: 1px solid #94a3b8;
  border-bottom: 1px solid #94a3b8;
}

/* N·도번·현장명·확관·합계·메뉴 — 두 단계 연하게 */
.qt thead th.th-base   { background: #eff6ff; }
/* 32A~65A — 한 단계 연하게 */
.qt thead th.th-inch   { background: #dbeafe; }
/* M65~M200 — 연한 딥오렌지 */
.qt thead th.th-metric { background: #ffedd5; color: #7c2d12; }

/* 바디 행 높이 */
.qt tbody tr { height: 64px; }

/* 기본 td */
.td-center { padding: 10px 4px; }

.td-initial {
  font-size: 13px;
  color: #334155;
  font-weight: 600;
  padding: 6px 4px;
  vertical-align: middle;
}

.td-initial-text {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: normal;
  word-break: break-all;
  line-height: 1.4;
  max-height: calc(1.4em * 3);
}

/* 현장명 — 헤더 제외 바디 셀만 왼쪽 정렬 */
.qt tbody .td-place {
  white-space: normal;
  word-break: keep-all;
  font-size: 14px;
  font-weight: 600;
  color: #0f172a;
  padding: 10px 8px;
  line-height: 1.5;
  text-align: left;
  cursor: pointer;
}

.place-date {
  margin-left: 4px;
  font-size: 14px;
  font-weight: 600;
  color: #ea580c;
  white-space: nowrap;
}

/* 확관 */
.td-lot {
  padding: 0 4px;
  vertical-align: middle;
}
.lot-stack {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  cursor: pointer;
}
.lot-inner {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  gap: 3px;
  white-space: nowrap;
}
.lot-manual {
  font-size: 12px;
  font-weight: 700;
  line-height: 1.2;
  white-space: nowrap;
}
.lot-num {
  font-size: 12px;
  font-weight: 600;
  color: #111827;
  white-space: nowrap;
  flex-shrink: 0;
}
.lot-name {
  font-size: 13px;
  font-weight: 700;
  color: #111827;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
  flex-shrink: 1;
}
.lot-input {
  width: 68px;
  flex-shrink: 0;
  padding: 3px 7px;
  border: 1px solid #94a3b8;
  border-radius: 6px;
  font-size: 13px;
  font-weight: 600;
  text-align: center;
  background: #f8fafc;
  color: #0f172a;
  outline: none;
  transition: border-color 0.15s, box-shadow 0.15s;
  /* 스핀버튼 숨김 */
  -moz-appearance: textfield;
}
.lot-input::-webkit-outer-spin-button,
.lot-input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
.lot-input:focus {
  border-color: #3b82f6;
  box-shadow: 0 0 0 2px rgba(59,130,246,0.2);
}
.lot-end {
  padding: 0;
  border: none;
  background: transparent;
  font: inherit;
  font-size: 13px;
  color: #111827;
  white-space: nowrap;
  cursor: pointer;
}
.lot-end-num--edited {
  color: #ef4444;
}

/* 차수별 색상 (입력창 제외) */
.round-1 .lot-num,
.round-1 .lot-name,
.round-1 .lot-end,
.round-1 .lot-manual { color: #111827; }

.round-2 .lot-num,
.round-2 .lot-name,
.round-2 .lot-end,
.round-2 .lot-manual { color: #ea580c; }

.round-3 .lot-num,
.round-3 .lot-name,
.round-3 .lot-end,
.round-3 .lot-manual { color: #16a34a; }

.round-4 .lot-num,
.round-4 .lot-name,
.round-4 .lot-end,
.round-4 .lot-manual { color: #7c3aed; }

/* 카운트 셀 */
.td-count { padding: 0; font-weight: 700; }
.td-count--inch   { background: #ffffff; }
.td-count--metric { background: #fff7ed; }
.td-count--return { background: #ef4444; }
.count-empty { display: block; height: 64px; }

/* 합계 */
.td-total {
  font-weight: 700;
  font-size: 14px;
  color: #0f172a;
  padding: 8px 4px;
}

/* 메뉴 텍스트 버튼 */
.menu-txt-btn {
  background: transparent;
  border: none;
  padding: 4px 0;
  font-size: 13px;
  font-weight: 600;
  color: #111827;
  cursor: pointer;
  text-decoration: none;
  white-space: nowrap;
}
.menu-txt-btn:hover { color: #374151; }
.td-menu--done {
  background: #ccfbf1;
}
.menu-txt-btn--done {
  color: #0f766e;
  font-weight: 800;
}
.place-running {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-left: 6px;
  padding: 1px 8px;
  border-radius: 999px;
  background: #e0f2fe;
  color: #0369a1;
  font-size: 11px;
  font-weight: 800;
  white-space: nowrap;
  vertical-align: middle;
}
.place-running-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: #0284c7;
  animation: place-running-pulse 1.2s ease-in-out infinite;
}
@keyframes place-running-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.25; }
}
.qt tbody .td-place--failed {
  color: #dc2626;
  font-weight: 800;
}

/* ── 다이얼로그 ── */
.dialog-overlay {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(15, 23, 42, 0.5);
  padding: 16px;
}
.dialog-box {
  background: #fff;
  border-radius: 16px;
  border: 1px solid #e2e8f0;
  box-shadow: 0 20px 48px rgba(15, 23, 42, 0.18);
  padding: 24px;
  width: 100%;
  max-width: 360px;
}
.dialog-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  margin-bottom: 20px;
}
.dialog-company {
  font-weight: 700;
  font-size: 14px;
  color: #0f172a;
  margin: 0;
}
.dialog-area {
  font-size: 12px;
  color: #64748b;
  margin: 4px 0 0;
}
.dialog-close {
  font-size: 12px;
  color: #94a3b8;
  background: transparent;
  border: none;
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
}
.dialog-actions {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(84px, 1fr));
  gap: 8px;
}
.da-btn {
  flex: 1;
  padding: 13px 8px;
  border-radius: 10px;
  border: 1px solid #e2e8f0;
  background: #f8fafc;
  font-size: 13px;
  font-weight: 600;
  color: #1e293b;
  cursor: pointer;
  transition: background 0.12s;
  white-space: nowrap;
}
.da-btn--blue   { background: #dbeafe; border-color: #bfdbfe; color: #1e40af; }
.da-btn--blue:hover   { background: #bfdbfe; }
.da-btn--teal  { background: #ccfbf1; border-color: #5eead4; color: #0f766e; }
.da-btn--teal:hover  { background: #99f6e4; }
.da-btn--green  { background: #dcfce7; border-color: #bbf7d0; color: #166534; }
.da-btn--green:hover  { background: #bbf7d0; }
.da-btn--purple { background: #ede9fe; border-color: #ddd6fe; color: #5b21b6; }
.da-btn--purple:hover { background: #ddd6fe; }
.da-btn--amber { background: #fef3c7; border-color: #fde68a; color: #92400e; }
.da-btn--amber:hover { background: #fde68a; }
.da-btn--slate { background: #f1f5f9; border-color: #cbd5e1; color: #334155; }
.da-btn--slate:hover { background: #e2e8f0; }
.da-btn--sky { background: #e0f2fe; border-color: #7dd3fc; color: #0369a1; }
.da-btn--sky:hover { background: #bae6fd; }
.da-btn:disabled { cursor: default; opacity: 0.55; }
.dialog-error { margin: 10px 0 0; color: #dc2626; font-size: 13px; font-weight: 700; }
.da-btn--danger { background: #fee2e2; border-color: #fecaca; color: #b91c1c; }
.da-btn--danger:hover { background: #fecaca; }

@media (max-width: 767px) {
  .qt-summary {
    justify-content: flex-start;
    padding: 0 2px;
    font-size: 15px;
  }

  .qt-scroll {
    display: none;
  }

  .qt-mobile-cards {
    display: flex;
    flex-direction: column;
    margin: 0 -16px;
    border-top: 1px solid #e2e8f0;
  }

  .qt-card {
    border: none;
    border-bottom: 1px solid #e2e8f0;
    border-radius: 0;
    background: #fff;
    box-shadow: none;
    padding: 12px 16px;
    cursor: pointer;
  }

  .qt-card--dragging {
    opacity: 0.55;
  }

  .qt-card-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
  }

  .qt-card-title {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
    color: #0f172a;
    font-size: 12px;
    line-height: 1.35;
  }

  .qt-card-title strong {
    font-size: 14px;
    line-height: 1.3;
    cursor: pointer;
  }

  .qt-card-index,
  .qt-card-date {
    color: #64748b;
    font-size: 10px;
    font-weight: 800;
  }

  .qt-card-index {
    width: fit-content;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }

  .qt-card-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 10px;
  }

  .qt-card-meta span {
    border-radius: 999px;
    background: #eff6ff;
    padding: 5px 9px;
    color: #1e3a8a;
    font-size: 11px;
    font-weight: 800;
  }

  .qt-card-lot {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    cursor: pointer;
    margin-top: 10px;
    border-radius: 12px;
    background: #f8fafc;
    padding: 9px 10px;
    color: #111827;
    font-size: 11px;
    font-weight: 800;
  }

  .qt-card-lot-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .qt-card-lot-num,
  .qt-card-lot span:last-child {
    flex-shrink: 0;
  }

  .qt-card-lot-start {
    flex-shrink: 0;
    font-size: 11px;
    font-weight: 800;
  }

  .qt-card-lot .lot-end {
    font-size: 11px;
  }

  .qt-card-toggle {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 12px;
    border-top: 1px solid #eef2f7;
    padding-top: 12px;
    color: #0f172a;
    font-size: 12px;
    font-weight: 900;
  }

  .qt-card-chevron {
    height: 18px;
    width: 18px;
    transition: transform 0.18s ease;
  }

  .qt-card--open .qt-card-chevron {
    transform: rotate(180deg);
  }

  .qt-card-counts {
    max-height: 0;
    overflow: hidden;
    transition: max-height 0.24s ease, opacity 0.18s ease, margin-top 0.18s ease;
    opacity: 0;
  }

  .qt-card--open .qt-card-counts {
    max-height: 190px;
    margin-top: 10px;
    opacity: 1;
  }

  .qt-card-count-row {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 6px;
    margin-bottom: 6px;
  }

  .qt-card-count-row:nth-child(2) {
    grid-template-columns: repeat(6, minmax(0, 1fr));
    margin-bottom: 0;
  }

}
</style>
