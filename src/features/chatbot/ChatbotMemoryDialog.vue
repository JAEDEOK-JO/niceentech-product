<script setup>
import ChatbotMemoryPanel from '@/features/chatbot/ChatbotMemoryPanel.vue'

defineProps({
  editable: { type: Boolean, default: false },
  userId: { type: String, default: '' },
})

const emit = defineEmits(['close'])
</script>

<template>
  <div class="fixed inset-0 z-50 flex items-stretch justify-center bg-black/40 md:items-center md:px-4 md:py-6" @click.self="emit('close')">
    <section class="flex h-full w-full flex-col bg-white p-4 md:h-[80vh] md:max-w-2xl md:rounded-2xl md:p-5">
      <div class="mb-3 flex items-center justify-between">
        <h2 class="text-lg font-semibold text-slate-900">챗봇 메모</h2>
        <button
          type="button"
          class="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          aria-label="닫기"
          @click="emit('close')"
        >
          <svg viewBox="0 0 20 20" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="1.8">
            <path d="M5 5l10 10M15 5L5 15" stroke-linecap="round" />
          </svg>
        </button>
      </div>
      <ChatbotMemoryPanel class="min-h-0 flex-1" :editable="editable" :user-id="userId" />
    </section>
  </div>
</template>
