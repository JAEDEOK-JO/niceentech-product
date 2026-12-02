<script setup>
import { ref, watch } from 'vue'
import { deleteQuantityRule, fetchQuantityRules } from '@/features/main/drawing-quality/quantityRules'

const props = defineProps({
  open: { type: Boolean, default: false },
})

const emit = defineEmits(['close'])

const rules = ref([])
const busy = ref(false)
const error = ref('')

async function load() {
  try {
    rules.value = await fetchQuantityRules()
  } catch {
    rules.value = []
    error.value = '규칙 조회 실패'
  }
}

watch(
  () => props.open,
  (open) => {
    if (!open) return
    error.value = ''
    void load()
  },
)

async function remove(rule) {
  if (busy.value || !window.confirm('이 규칙을 삭제할까요?')) return
  busy.value = true
  error.value = ''
  try {
    await deleteQuantityRule(rule.id)
    await load()
  } catch {
    error.value = '규칙 삭제 실패'
  } finally {
    busy.value = false
  }
}

const formatDate = (value) => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${String(date.getFullYear()).slice(2)}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`
}
</script>

<template>
  <div v-if="open" class="rule-overlay">
    <div class="rule-box">
      <div class="rule-head">
        <p class="rule-title">판독 규칙</p>
        <button type="button" class="rule-close" @click="emit('close')">닫기</button>
      </div>

      <p v-if="error" class="rule-error">{{ error }}</p>

      <div class="rule-list">
        <p v-if="rules.length === 0" class="rule-empty">규칙 없음</p>
        <article v-for="rule in rules" :key="rule.id" class="rule-item">
          <div class="rule-meta">
            <span>{{ rule.created_by_name || '-' }} · {{ formatDate(rule.created_at) }}</span>
            <button type="button" class="rule-delete" :disabled="busy" @click="remove(rule)">삭제</button>
          </div>
          <p class="rule-text">{{ rule.rule }}</p>
          <p v-if="rule.source" class="rule-from">{{ rule.source }}</p>
        </article>
      </div>
    </div>
  </div>
</template>

<style scoped>
.rule-overlay {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(15, 23, 42, 0.55);
}
.rule-box {
  display: flex;
  width: min(720px, 100%);
  max-height: min(85vh, 820px);
  flex-direction: column;
  padding: 22px;
  border-radius: 16px;
  background: #fff;
  box-shadow: 0 20px 48px rgba(15, 23, 42, 0.2);
}
.rule-head { display: flex; align-items: center; justify-content: space-between; }
.rule-title { margin: 0; font-size: 15px; font-weight: 800; color: #0f172a; }
.rule-close { border: none; background: transparent; color: #64748b; font-size: 13px; font-weight: 700; cursor: pointer; }
.rule-source {
  margin: 12px 0 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: #fff7ed;
  color: #9a3412;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.5;
  white-space: pre-line;
}
.rule-form { margin-top: 12px; }
.rule-input {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid #cbd5e1;
  border-radius: 10px;
  font-size: 13px;
  line-height: 1.5;
  resize: vertical;
}
.rule-input:focus { outline: none; border-color: #fb923c; box-shadow: 0 0 0 3px #ffedd5; }
.rule-form-row { display: flex; justify-content: flex-end; margin-top: 8px; }
.rule-save {
  height: 36px;
  padding: 0 18px;
  border: none;
  border-radius: 10px;
  background: #ea580c;
  color: #fff;
  font-size: 13px;
  font-weight: 800;
  cursor: pointer;
}
.rule-save:disabled { opacity: 0.5; cursor: default; }
.rule-error { margin: 8px 0 0; color: #dc2626; font-size: 13px; font-weight: 700; }
.rule-list { min-height: 0; margin-top: 16px; overflow-y: auto; border-top: 1px solid #e2e8f0; }
.rule-empty { margin: 0; padding: 20px 0; color: #94a3b8; font-size: 13px; text-align: center; }
.rule-item { padding: 12px 2px; border-bottom: 1px solid #f1f5f9; }
.rule-meta { display: flex; align-items: center; gap: 8px; color: #64748b; font-size: 12px; }
.rule-delete { margin-left: auto; border: none; background: transparent; color: #dc2626; font-size: 12px; font-weight: 700; cursor: pointer; }
.rule-from { margin: 4px 0 0; color: #94a3b8; font-size: 12px; }
.rule-text { margin: 6px 0 0; color: #0f172a; font-size: 13px; font-weight: 600; line-height: 1.55; white-space: pre-line; }
</style>
