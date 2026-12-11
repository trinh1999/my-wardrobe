<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { Heart } from "@lucide/vue";
import { useWardrobe } from "../stores/wardrobe";
import { useUi } from "../stores/ui";
import ClothingCard from "../components/ClothingCard.vue";
import RefinableOutfit from "../components/RefinableOutfit.vue";
import EmptyState from "../components/EmptyState.vue";
const store = useWardrobe(),
  ui = useUi(),
  route = useRoute(),
  tab = ref(route.query.tab === "clothes" ? "clothes" : "outfits");
watch(
  () => route.query.tab,
  (value) => (tab.value = value === "clothes" ? "clothes" : "outfits"),
);
const favorites = computed(() => store.clothes.filter((c) => c.favorite));
</script>
<template>
  <section class="page-intro">
    <div>
      <span class="eyebrow">GIỮ LẠI NHỮNG ĐIỀU BẠN YÊU</span>
      <h1>Những lựa chọn <em>yêu thích.</em></h1>
      <p>Các món đồ và bản phối khiến bạn cảm thấy là chính mình.</p>
    </div>
    <Heart :size="30" :stroke-width="1" />
  </section>
  <div class="segment-tabs">
    <button :class="{ active: tab === 'outfits' }" @click="tab = 'outfits'">
      Outfit đã lưu <span>{{ store.outfits.length }}</span></button
    ><button :class="{ active: tab === 'clothes' }" @click="tab = 'clothes'">
      Món đồ yêu thích <span>{{ favorites.length }}</span>
    </button>
  </div>
  <template v-if="tab === 'outfits'"
    ><div v-if="store.outfits.length" class="outfit-grid">
      <RefinableOutfit
        v-for="outfit in store.outfits"
        :key="outfit.id"
        :outfit="outfit"
        saved
      />
    </div>
    <EmptyState
      v-else
      title="Lưu lại một chút cảm hứng"
      description="Nhấn trái tim trên bản phối bạn thích. Các outfit đã lưu sẽ xuất hiện ở đây."
    /><RouterLink
      v-if="!store.outfits.length"
      class="button centered-button"
      to="/style"
      >Khám phá phối đồ</RouterLink
    ></template
  ><template v-else
    ><div v-if="favorites.length" class="clothing-grid">
      <ClothingCard
        v-for="item in favorites"
        :key="item.id"
        :item="item"
        @edit="ui.openEditor"
      />
    </div>
    <EmptyState
      v-else
      title="Món đồ nào làm bạn mỉm cười?"
      description="Chạm trái tim trên món đồ trong tủ để giữ chúng ở ngay đây."
    /><RouterLink
      v-if="!favorites.length"
      class="button centered-button"
      to="/wardrobe"
      >Đến tủ đồ</RouterLink
    ></template
  >
</template>
