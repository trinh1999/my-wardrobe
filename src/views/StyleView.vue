<script setup lang="ts">
import { ref, watch } from "vue";
import { useRoute } from "vue-router";
import { Sparkles, RefreshCw, ArrowDown } from "@lucide/vue";
import { styles, seasons, occasions, type Outfit } from "../types";
import { useWardrobe } from "../stores/wardrobe";
import { useUi } from "../stores/ui";
import { generateOutfits } from "../services/recommendation";
import OutfitCard from "../components/OutfitCard.vue";
import EmptyState from "../components/EmptyState.vue";
const store = useWardrobe(),
  ui = useUi(),
  route = useRoute();
const anchorId = ref(String(route.query.anchor ?? "")),
  occasion = ref("Hằng ngày"),
  style = ref("Tối giản"),
  season = ref("Quanh năm"),
  results = ref<Outfit[]>([]),
  generating = ref(false),
  generated = ref(false),
  seed = ref(0);
async function generate() {
  generating.value = true;
  await new Promise((resolve) => setTimeout(resolve, 120));
  results.value = generateOutfits(store.clothes, {
    anchorId: anchorId.value || undefined,
    occasion: occasion.value,
    style: style.value,
    season: season.value,
    seed: seed.value++,
  });
  generated.value = true;
  generating.value = false;
}
watch(
  () => JSON.stringify(store.clothes.map((c) => [c.id, c.updatedAt])),
  () => {
    results.value = [];
    generated.value = false;
    if (!store.clothes.some((c) => c.id === anchorId.value))
      anchorId.value = "";
  },
);
watch([anchorId, occasion, style, season], () => {
  results.value = [];
  generated.value = false;
});
function update(outfit: Outfit) {
  results.value = results.value.map((o) => (o.id === outfit.id ? outfit : o));
}
</script>
<template>
  <section class="page-intro">
    <div>
      <span class="eyebrow">CẢM HỨNG TỪ CHÍNH TỦ ĐỒ</span>
      <h1>Hôm nay, bạn muốn <em>mặc gì?</em></h1>
      <p>Một vài lựa chọn nhỏ, một cách kết hợp mới.</p>
    </div>
    <span class="feature-label"><Sparkles :size="16" />Gợi ý offline</span>
  </section>
  <section class="styling-panel">
    <div class="styling-heading">
      <span class="round-icon"
        ><Sparkles :size="24" :stroke-width="1.3"
      /></span>
      <div>
        <h2>Bắt đầu với cảm hứng của bạn</h2>
        <p>Chọn món đồ chủ đạo, phần còn lại để tủ đồ gợi ý.</p>
      </div>
    </div>
    <div class="styling-form">
      <label
        >Món đồ chủ đạo<select v-model="anchorId">
          <option value="">Tự do kết hợp</option>
          <option v-for="item in store.clothes" :key="item.id" :value="item.id">
            {{ item.name }}
          </option>
        </select></label
      ><label
        >Bạn sẽ đi đâu?<select v-model="occasion">
          <option v-for="o in occasions" :key="o">{{ o }}</option>
        </select></label
      ><label
        >Phong cách mong muốn<select v-model="style">
          <option v-for="s in styles" :key="s">{{ s }}</option>
        </select></label
      ><label
        >Mùa / thời tiết<select v-model="season">
          <option v-for="s in seasons" :key="s">{{ s }}</option>
        </select></label
      >
    </div>
    <div class="styling-footer">
      <p>Chỉ sử dụng những món bạn thực sự có. Không cần kết nối mạng.</p>
      <button
        class="button"
        :disabled="!store.clothes.length || generating"
        @click="generate"
      >
        <Sparkles :size="18" :class="{ spin: generating }" />{{
          generating ? "Đang tìm cảm hứng…" : "Gợi ý phối đồ"
        }}
      </button>
    </div>
  </section>
  <div v-if="results.length" class="section">
    <div class="section-heading">
      <div>
        <span class="eyebrow">MỘT CHÚT MỚI MẺ CHO NGÀY HÔM NAY</span>
        <h2>{{ results.length }} cách kết hợp dành cho bạn</h2>
      </div>
      <button class="text-button" :disabled="generating" @click="generate">
        <RefreshCw :size="16" />Tạo lại
      </button>
    </div>
    <p v-if="results.length < 3" class="helper result-explanation">
      Tủ hiện có {{ results.length }} cách kết hợp khác nhau theo cấu trúc trang
      phục. Thêm món đồ để có nhiều lựa chọn hơn.
    </p>
    <div class="outfit-grid">
      <OutfitCard
        v-for="outfit in results"
        :key="outfit.id"
        :outfit="outfit"
        @update="update"
      />
    </div>
    <p class="helper">
      Điểm phù hợp là đánh giá từ quy tắc màu sắc, phong cách và hoàn cảnh; bạn
      luôn là người quyết định cách mặc.
    </p>
  </div>
  <EmptyState
    v-else-if="!store.clothes.length"
    title="Cảm hứng cần một khởi đầu"
    description="Thêm quần áo vào tủ để nhận gợi ý từ chính những món đồ của bạn."
    action="Thêm món đồ"
    @action="ui.openEditor()"
  />
  <div v-else-if="!generated" class="styling-await">
    <ArrowDown :size="20" />
    <h3>Một phong cách mới đang chờ bạn</h3>
    <p>Chọn tùy thích rồi nhấn “Gợi ý phối đồ”.</p>
  </div>
  <EmptyState
    v-else
    title="Chưa tìm được kết hợp phù hợp"
    description="Thử đổi món đồ chủ đạo hoặc thêm các món thuộc danh mục khác."
  />
</template>
