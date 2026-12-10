<script setup lang="ts">
import { Shirt, ArrowUpRight } from "@lucide/vue";
defineProps<{
  title: string;
  description: string;
  action?: string;
  compact?: boolean;
}>();
defineEmits<{ action: [] }>();
</script>
<template>
  <div class="empty-state" :class="{ compact }">
    <span class="empty-icon"><Shirt :size="30" :stroke-width="1.25" /></span>
    <h3>{{ title }}</h3>
    <p>{{ description }}</p>
    <button v-if="action" class="text-button" @click="$emit('action')">
      {{ action }}<ArrowUpRight :size="16" />
    </button>
  </div>
</template>
