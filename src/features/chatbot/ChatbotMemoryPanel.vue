<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useDialog } from '@/composables/useDialog'
import {
  deleteChatbotMemory,
  fetchChatbotMemory,
  MEMORY_KINDS,
  saveChatbotMemory,
} from '@/features/chatbot/chatbotMemory'
import { vVirtualKeyboard } from '@/features/virtual-keyboard/directives/vVirtualKeyboard'

const props = defineProps({
  editable: { type: Boolean, default: false },
  userId: { type: String, default: '' },
})

const { confirm } = useDialog()

const KIND_LABELS = Object.fromEntries(MEMORY_KINDS.map((kind) => [kind.key, kind.label]))
const KIND_CLASSES = {
  rule: 'bg-emerald-100 text-emerald-700',
  learned: 'bg-amber-100 text-amber-700',
  value: 'bg-sky-100 text-sky-700',
}

const notes = ref([])
const loading = ref(false)
const busyId = ref(null)
const errorMessage = ref('')
const activeKind = ref('all')
const query = ref('')
const form = reactive({ open: false, id: null, topic: '', note: '', keywords: '' })

const tabs = computed(() => [
  { key: 'all', label: '전체', count: notes.value.length },
  ...MEMORY_KINDS.map((kind) => ({
    ...kind,
    count: notes.value.filter((note) => note.kind === kind.key).length,
  })),
])

const visible = computed(() => {
  const words = query.value.trim().toLowerCase()
  return notes.value.filter((note) => {
    if (activeKind.value !== 'all' && note.kind !== activeKind.value) return false
    if (!words) return true
    return [note.topic, note.note, ...(note.keywords ?? [])].join(' ').toLowerCase().includes(words)
  })
})

function formatDate(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (number) => String(number).padStart(2, '0')
  return `${String(date.getFullYear()).slice(2)}.${pad(date.getMonth() + 1)}.${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

async function load() {
  loading.value = true
  errorMessage.value = ''
  try {
    notes.value = await fetchChatbotMemory()
  } catch {
    errorMessage.value = '메모를 불러오지 못했습니다.'
  } finally {
    loading.value = false
  }
}

function openForm(note = null) {
  form.open = true
  form.id = note?.id ?? null
  form.topic = note?.topic ?? ''
  form.note = note?.note ?? ''
  form.keywords = (note?.keywords ?? []).join(', ')
}

function closeForm() {
  form.open = false
  form.id = null
}

async function save() {
  if (!form.topic.trim() || !form.note.trim() || busyId.value) return
  busyId.value = form.id ?? 'new'
  errorMessage.value = ''
  try {
    const saved = await saveChatbotMemory(form, props.userId)
    notes.value = [saved, ...notes.value.filter((note) => note.id !== saved.id)]
    closeForm()
  } catch (error) {
    errorMessage.value = error?.code === '23505' ? '같은 이름의 기준이 있습니다.' : '저장하지 못했습니다.'
  } finally {
    busyId.value = null
  }
}

async function remove(note) {
  if (busyId.value) return
  if (!await confirm('삭제하시겠습니까?')) return
  busyId.value = note.id
  errorMessage.value = ''
  try {
    await deleteChatbotMemory(note.id)
    notes.value = notes.value.filter((item) => item.id !== note.id)
    if (form.id === note.id) closeForm()
  } catch {
    errorMessage.value = '삭제하지 못했습니다.'
  } finally {
    busyId.value = null
  }
}

onMounted(load)
</script>

<template>
  <div class="flex min-h-0 flex-col gap-3">
    <div class="flex flex-wrap items-center gap-1.5">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        type="button"
        class="rounded-full px-3 py-1.5 text-xs font-bold transition-colors"
        :class="activeKind === tab.key ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'"
        @click="activeKind = tab.key"
      >
        {{ tab.label }} {{ tab.count }}
      </button>
      <button
        v-if="editable"
        type="button"
        class="ml-auto rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white"
        @click="openForm()"
      >
        기준 추가
      </button>
    </div>

    <input
      v-model="query"
      v-virtual-keyboard
      type="search"
      placeholder="검색"
      class="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-slate-400"
    />

    <div v-if="errorMessage" class="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-bold text-red-600">
      {{ errorMessage }}
    </div>

    <form
      v-if="form.open && !form.id"
      class="grid gap-2 rounded-xl border border-slate-300 bg-white p-3"
      @submit.prevent="save"
    >
      <input
        v-model="form.topic"
        v-virtual-keyboard
        maxlength="120"
        placeholder="이름"
        class="rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-slate-400"
      />
      <textarea
        v-model="form.note"
        v-virtual-keyboard
        maxlength="600"
        rows="3"
        placeholder="내용"
        class="resize-y rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-slate-400"
      />
      <input
        v-model="form.keywords"
        v-virtual-keyboard
        placeholder="검색어 (쉼표로 구분)"
        class="rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-slate-400"
      />
      <div class="flex justify-end gap-2">
        <button type="button" class="rounded-lg px-3 py-1.5 text-xs font-bold text-slate-500 hover:bg-slate-100" @click="closeForm">취소</button>
        <button type="submit" class="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40" :disabled="busyId === 'new'">저장</button>
      </div>
    </form>

    <div v-if="loading" class="py-10 text-center text-sm font-bold text-slate-400">불러오는 중입니다.</div>

    <div v-else class="grid min-h-0 gap-2 overflow-y-auto">
      <article
        v-for="note in visible"
        :key="note.id"
        class="rounded-xl border border-slate-200 bg-slate-50 p-3"
      >
        <form v-if="form.open && form.id === note.id" class="grid gap-2" @submit.prevent="save">
          <input
            v-model="form.topic"
            v-virtual-keyboard
            maxlength="120"
            placeholder="이름"
            class="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-slate-400"
          />
          <textarea
            v-model="form.note"
            v-virtual-keyboard
            maxlength="600"
            rows="3"
            placeholder="내용"
            class="resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-slate-400"
          />
          <input
            v-model="form.keywords"
            v-virtual-keyboard
            placeholder="검색어 (쉼표로 구분)"
            class="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-slate-400"
          />
          <div class="flex justify-end gap-2">
            <button type="button" class="rounded-lg px-3 py-1.5 text-xs font-bold text-slate-500 hover:bg-slate-200" @click="closeForm">취소</button>
            <button type="submit" class="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40" :disabled="busyId === note.id">저장</button>
          </div>
        </form>

        <div v-else class="flex items-start gap-3">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="rounded-full px-2 py-0.5 text-[11px] font-bold" :class="KIND_CLASSES[note.kind] || 'bg-slate-200 text-slate-600'">
                {{ KIND_LABELS[note.kind] || note.kind }}
              </span>
              <span class="text-xs font-bold text-slate-700">{{ note.topic }}</span>
              <span class="text-[11px] text-slate-400">{{ formatDate(note.updated_at) }}</span>
              <span v-if="note.kind !== 'rule'" class="text-[11px] text-slate-400">사용 {{ note.hit_count }}회</span>
            </div>
            <p class="mt-1.5 whitespace-pre-wrap break-words text-sm text-slate-800">{{ note.note }}</p>
            <div v-if="note.keywords?.length" class="mt-1.5 flex flex-wrap gap-1">
              <span v-for="word in note.keywords" :key="word" class="rounded-md bg-white px-1.5 py-0.5 text-[11px] text-slate-500">
                {{ word }}
              </span>
            </div>
            <p v-if="note.source_question" class="mt-1.5 truncate text-xs text-slate-400">{{ note.source_question }}</p>
          </div>
          <div v-if="editable" class="flex shrink-0 gap-1">
            <button
              type="button"
              class="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-600"
              @click="openForm(note)"
            >
              수정
            </button>
            <button
              type="button"
              class="rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-bold text-red-500 disabled:opacity-40"
              :disabled="busyId === note.id"
              @click="remove(note)"
            >
              삭제
            </button>
          </div>
        </div>
      </article>

      <div v-if="visible.length === 0" class="rounded-xl border border-dashed border-slate-200 py-8 text-center text-sm font-bold text-slate-400">
        메모가 없습니다.
      </div>
    </div>
  </div>
</template>
