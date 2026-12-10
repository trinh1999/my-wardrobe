<script setup lang="ts">
import { Heart } from "@lucide/vue";
import type { Clothing } from "../types";
import { useWardrobe } from "../stores/wardrobe";
import ItemImage from "./ItemImage.vue";
defineProps<{ item: Clothing }>();
defineEmits<{ edit: [item: Clothing] }>();
const store = useWardrobe();
</script>
<template>
  <article class="clothing-card">
    <div class="clothing-photo">
      <button
        class="photo-link"
        :aria-label="`Xem ${item.name}`"
        @click="$emit('edit', item)"
      >
        <ItemImage :item="item" /></button
      ><button
        class="favorite-button"
        :class="{ selected: item.favorite }"
        :aria-label="
          item.favorite ? 'Bỏ yêu thích ' + item.name : 'Yêu thích ' + item.name
        "
        :aria-pressed="item.favorite"
        @click="store.toggleFavorite(item)"
      >
        <Heart
          :size="18"
          :fill="item.favorite ? 'currentColor' : 'none'"
        /></button
      ><span class="photo-tag">{{ item.category }}</span>
    </div>
    <button class="card-title" @click="$emit('edit', item)">
      {{ item.name }}
    </button>
    <div class="card-meta">
      <span class="color-dot" :style="{ background: item.color }"></span
      ><span>{{ item.styles.join(" · ") || "Phong cách của bạn" }}</span
      ><span class="wear-label">{{ item.wearCount }} lần mặc</span>
    </div>
  </article>
</template>
