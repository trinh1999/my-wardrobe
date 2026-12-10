<script setup lang="ts">
import { computed } from "vue";
import { useBlobUrl } from "../composables/useBlobUrl";
import type { Clothing } from "../types";
const props = defineProps<{ item: Clothing; contain?: boolean }>();
const url = useBlobUrl(
  computed(() => props.item.processedImage ?? props.item.image),
);
</script>
<template>
  <img :src="url" :alt="item.name" :class="{ contain }" loading="lazy" />
</template>
