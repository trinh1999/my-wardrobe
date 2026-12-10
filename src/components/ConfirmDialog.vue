<script setup lang="ts">
import { onMounted, ref } from "vue";
import { AlertTriangle } from "@lucide/vue";
defineProps<{
  title: string;
  message: string;
  busy?: boolean;
  label?: string;
}>();
const emit = defineEmits<{ confirm: []; cancel: [] }>();
const dialog = ref<HTMLDialogElement>();
onMounted(() => dialog.value?.showModal());
</script>
<template>
  <dialog
    ref="dialog"
    class="confirm-dialog"
    @cancel.prevent="!busy && emit('cancel')"
    aria-labelledby="confirm-title"
  >
    <div class="dialog-body">
      <span class="round-icon"><AlertTriangle :size="24" /></span>
      <h2 id="confirm-title">{{ title }}</h2>
      <p>{{ message }}</p>
      <div class="button-row">
        <button
          class="button secondary"
          :disabled="busy"
          @click="emit('cancel')"
        >
          Hủy</button
        ><button
          class="button danger"
          :disabled="busy"
          @click="emit('confirm')"
        >
          {{ busy ? "Đang xử lý…" : label || "Xác nhận" }}
        </button>
      </div>
    </div>
  </dialog>
</template>
