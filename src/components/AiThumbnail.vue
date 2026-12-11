<script setup lang="ts">
import { ref, watch, onBeforeUnmount } from "vue";
import type { Clothing } from "../types";
import { thumbnail } from "../services/ai/images";
const props = defineProps<{ item: Clothing }>(),
  src = ref("");
let job = 0;
watch(
  () => [
    props.item.image,
    props.item.processedImage,
    JSON.stringify(props.item.aiCrop),
  ],
  async () => {
    const current = ++job;
    try {
      const image = await thumbnail(
        props.item.processedImage ?? props.item.image,
        props.item.id,
        320,
        props.item.aiCrop,
      );
      if (current === job) src.value = `data:image/jpeg;base64,${image.data}`;
    } catch {
      if (current === job) src.value = "";
    }
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  job++;
});
</script>
<template>
  <img v-if="src" :src="src" :alt="`Ảnh nhỏ gửi AI: ${item.name}`" /><span
    v-else
    >Không đọc được ảnh: {{ item.name }}</span
  >
</template>
