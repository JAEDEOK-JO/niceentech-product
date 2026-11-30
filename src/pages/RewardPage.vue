<script setup>
import { computed, ref } from 'vue'
import { useAuth } from '@/composables/useAuth'
import { useProfile } from '@/composables/useProfile'
import RewardDashboard from '@/features/worker-management/reward/RewardDashboard.vue'
import RewardPaymentView from '@/features/worker-management/reward/RewardPaymentView.vue'
import { canReviewWorkerRewards } from '@/features/worker-management/rewardAccess'
import { isSuperAdmin } from '@/utils/adminAccess'

const { session } = useAuth()
const { profile } = useProfile(session)
const canReview = computed(() => canReviewWorkerRewards(profile.value?.role, profile.value?.name))
const canManagePayment = computed(() => isSuperAdmin(profile.value?.role))
const tab = ref('reward')
const tabs = [
  { id: 'reward', label: '포상' },
  { id: 'payment', label: '입금' },
]
</script>

<template>
  <main class="min-h-screen bg-white px-[5px] py-5 sm:px-5">
    <div v-if="canManagePayment" class="mb-3 flex w-fit gap-1 rounded-xl border border-slate-200 bg-white p-1">
      <button
        v-for="item in tabs"
        :key="item.id"
        type="button"
        class="rounded-lg px-4 py-2 text-sm font-extrabold transition-colors"
        :class="tab === item.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'"
        @click="tab = item.id"
      >
        {{ item.label }}
      </button>
    </div>
    <RewardPaymentView v-if="canManagePayment && tab === 'payment'" />
    <RewardDashboard v-else :can-review="canReview" />
  </main>
</template>
