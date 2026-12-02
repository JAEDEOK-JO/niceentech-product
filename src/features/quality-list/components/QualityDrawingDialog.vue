<script setup lang="ts">
import { ref, watch } from 'vue'
import type { QualityListRow } from '../types/quality'
import { fetchQualityDrawings, type QualityDrawing } from '../services/qualityDrawings'

const props = defineProps<{ item: QualityListRow | null }>()
const emit = defineEmits<{ close: [] }>()

const drawings = ref<QualityDrawing[]>([])
const selectedId = ref<number | null>(null)
const loading = ref(false)
const error = ref('')

const selected = () => drawings.value.find((drawing) => drawing.id === selectedId.value) ?? null

watch(
  () => props.item?.id,
  async () => {
    drawings.value = []
    selectedId.value = null
    error.value = ''
    if (!props.item) return
    loading.value = true
    try {
      drawings.value = await fetchQualityDrawings(props.item)
      selectedId.value = drawings.value[0]?.id ?? null
    } catch {
      error.value = '도면 조회 실패'
    } finally {
      loading.value = false
    }
  },
  { immediate: true },
)
</script>

<template>
  <div v-if="item" class="qd-overlay">
    <div class="qd-box">
      <div class="qd-side">
        <div class="qd-head">
          <div class="qd-title">
            <p class="qd-company">{{ item.company }} {{ item.place }}</p>
            <p v-if="item.area" class="qd-area">{{ item.area }}</p>
          </div>
          <button type="button" class="qd-close" @click="emit('close')">닫기</button>
        </div>
        <div class="qd-list">
          <p v-if="loading" class="qd-empty">조회 중</p>
          <p v-else-if="error" class="qd-empty qd-empty--error">{{ error }}</p>
          <p v-else-if="drawings.length === 0" class="qd-empty">도면 없음</p>
          <button
            v-for="drawing in drawings"
            :key="drawing.id"
            type="button"
            class="qd-item"
            :class="{ 'qd-item--active': drawing.id === selectedId }"
            @click="selectedId = drawing.id"
          >
            <span class="qd-name">{{ drawing.name }}</span>
            <span v-if="drawing.group" class="qd-group">{{ drawing.group }}</span>
          </button>
        </div>
      </div>
      <div class="qd-view">
        <iframe v-if="selected()" :key="selectedId ?? 0" :src="selected()!.viewUrl" title="도면" class="qd-frame" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.qd-overlay {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(15, 23, 42, 0.6);
}
.qd-box {
  display: flex;
  width: min(1400px, 100%);
  height: min(92vh, 1000px);
  overflow: hidden;
  border-radius: 16px;
  background: #fff;
  box-shadow: 0 20px 48px rgba(15, 23, 42, 0.25);
}
.qd-side {
  display: flex;
  width: 280px;
  flex-shrink: 0;
  flex-direction: column;
  border-right: 1px solid #e2e8f0;
  padding: 18px;
}
.qd-head {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 14px;
}
.qd-title { min-width: 0; }
.qd-company { margin: 0; font-size: 14px; font-weight: 800; color: #0f172a; }
.qd-area { margin: 4px 0 0; font-size: 12px; font-weight: 600; color: #64748b; }
.qd-close {
  flex-shrink: 0;
  border: none;
  background: transparent;
  color: #64748b;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}
.qd-list {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
}
.qd-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 12px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #fff;
  text-align: left;
  cursor: pointer;
}
.qd-item:hover { background: #f8fafc; }
.qd-item--active { border-color: #93c5fd; background: #eff6ff; }
.qd-name { font-size: 13px; font-weight: 700; color: #1e293b; word-break: break-all; }
.qd-group { font-size: 12px; color: #64748b; }
.qd-empty { margin: 0; padding: 12px; font-size: 13px; color: #94a3b8; }
.qd-empty--error { color: #dc2626; }
.qd-view { min-width: 0; flex: 1; background: #f1f5f9; }
.qd-frame { width: 100%; height: 100%; border: none; }

@media (max-width: 768px) {
  .qd-box { flex-direction: column; }
  .qd-side { width: auto; max-height: 34%; border-right: none; border-bottom: 1px solid #e2e8f0; }
}
</style>
