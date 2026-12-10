<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { Plus, Search, SlidersHorizontal, X } from "@lucide/vue";
import { categories, styles, seasons } from "../types";
import { useWardrobe } from "../stores/wardrobe";
import { useUi } from "../stores/ui";
import ClothingCard from "../components/ClothingCard.vue";
import EmptyState from "../components/EmptyState.vue";
const store = useWardrobe(),
  ui = useUi(),
  route = useRoute();
const search = ref(""),
  category = ref(String(route.query.category ?? "")),
  season = ref(""),
  style = ref(""),
  color = ref(""),
  sort = ref("newest"),
  filters = ref(false);
const colorNames = [
  { name: "Đen", value: "#222222" },
  { name: "Trắng", value: "#f5f5f0" },
  { name: "Be", value: "#d8c8b8" },
  { name: "Nâu", value: "#805c40" },
  { name: "Xanh lá", value: "#8b9d83" },
  { name: "Xanh dương", value: "#4169a1" },
  { name: "Đỏ", value: "#c94c4c" },
  { name: "Hồng", value: "#e6a7bc" },
];
function colorDistance(a: string, b: string) {
  const rgb = (v: string) =>
    v
      .slice(1)
      .match(/../g)!
      .map((x) => parseInt(x, 16));
  const x = rgb(a),
    y = rgb(b);
  return Math.sqrt(x.reduce((sum, v, i) => sum + (v - y[i]!) ** 2, 0));
}
const filtered = computed(() =>
  store.clothes
    .filter(
      (c) =>
        c.name
          .toLocaleLowerCase("vi")
          .includes(search.value.toLocaleLowerCase("vi")) &&
        (!category.value || c.category === category.value) &&
        (!season.value ||
          c.seasons.includes(season.value) ||
          c.seasons.includes("Quanh năm")) &&
        (!style.value || c.styles.includes(style.value)) &&
        (!color.value || colorDistance(c.color, color.value) < 95),
    )
    .sort((a, b) =>
      sort.value === "oldest"
        ? a.createdAt.localeCompare(b.createdAt)
        : sort.value === "most"
          ? b.wearCount - a.wearCount
          : sort.value === "least"
            ? a.wearCount - b.wearCount
            : b.createdAt.localeCompare(a.createdAt),
    ),
);
watch(
  () => route.query.category,
  (value) => (category.value = String(value ?? "")),
);
function clear() {
  search.value = "";
  category.value = "";
  season.value = "";
  style.value = "";
  color.value = "";
}
</script>
<template>
  <section class="page-intro">
    <div>
      <span class="eyebrow">BỘ SƯU TẬP CÁ NHÂN</span>
      <h1>Tủ đồ <em>của bạn.</em></h1>
      <p>
        {{ store.clothes.length }} món đồ, vô vàn cách kể câu chuyện của mình.
      </p>
    </div>
    <button class="button" @click="ui.openEditor()">
      <Plus :size="18" />Thêm món đồ
    </button>
  </section>
  <div class="wardrobe-toolbar">
    <label class="search-field"
      ><Search :size="19" /><input
        v-model="search"
        placeholder="Tìm món đồ trong tủ…"
        aria-label="Tìm theo tên" /></label
    ><button
      class="button secondary filter-button"
      :class="{ 'active-filter': filters }"
      @click="filters = !filters"
      :aria-expanded="filters"
    >
      <SlidersHorizontal :size="17" />Bộ lọc<span
        v-if="season || style || color"
        class="filter-dot"
      /></button
    ><select v-model="sort" aria-label="Sắp xếp món đồ">
      <option value="newest">Mới nhất</option>
      <option value="oldest">Cũ nhất</option>
      <option value="most">Mặc nhiều nhất</option>
      <option value="least">Mặc ít nhất</option>
    </select>
  </div>
  <div class="category-tabs">
    <button class="chip" :class="{ active: !category }" @click="category = ''">
      Tất cả <span>{{ store.clothes.length }}</span></button
    ><button
      v-for="c in categories"
      :key="c"
      class="chip"
      :class="{ active: category === c }"
      @click="category = c"
    >
      {{ c }}
    </button>
  </div>
  <div v-if="filters" class="filter-panel">
    <label
      >Mùa<select v-model="season">
        <option value="">Tất cả mùa</option>
        <option v-for="s in seasons" :key="s">{{ s }}</option>
      </select></label
    ><label
      >Phong cách<select v-model="style">
        <option value="">Tất cả phong cách</option>
        <option v-for="s in styles" :key="s">{{ s }}</option>
      </select></label
    ><label
      >Màu gần nhất<select v-model="color">
        <option value="">Tất cả màu</option>
        <option v-for="c in colorNames" :key="c.value" :value="c.value">
          {{ c.name }}
        </option>
      </select></label
    ><button class="text-button" @click="clear">
      <X :size="16" />Xóa bộ lọc
    </button>
  </div>
  <p class="results-count">
    {{ filtered.length }} món đồ <span v-if="category"> / {{ category }}</span>
  </p>
  <div v-if="filtered.length" class="clothing-grid">
    <ClothingCard
      v-for="item in filtered"
      :key="item.id"
      :item="item"
      @edit="ui.openEditor"
    />
  </div>
  <EmptyState
    v-else
    :title="
      store.clothes.length
        ? 'Chưa tìm thấy món đồ'
        : 'Chỗ cho những món đồ bạn yêu'
    "
    :description="
      store.clothes.length
        ? 'Thử một từ khóa hoặc bộ lọc khác nhé.'
        : 'Chụp ảnh hoặc chọn từ thư viện để bắt đầu xây dựng tủ đồ của riêng bạn.'
    "
    :action="store.clothes.length ? 'Xóa bộ lọc' : 'Thêm món đồ đầu tiên'"
    @action="store.clothes.length ? clear() : ui.openEditor()"
  />
</template>
