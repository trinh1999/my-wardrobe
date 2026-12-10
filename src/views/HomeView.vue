<script setup lang="ts">
import { computed } from "vue";
import {
  ArrowUpRight,
  Plus,
  Shirt,
  Heart,
  Layers3,
  Leaf,
  Sparkles,
  ChevronRight,
} from "@lucide/vue";
import { useWardrobe } from "../stores/wardrobe";
import { useUi } from "../stores/ui";
import { categories } from "../types";
import ClothingCard from "../components/ClothingCard.vue";
import WardrobeArt from "../components/WardrobeArt.vue";
import EmptyState from "../components/EmptyState.vue";
import OutfitCard from "../components/OutfitCard.vue";
import { generateOutfits } from "../services/recommendation";
const store = useWardrobe(),
  ui = useUi();
const favoriteCount = computed(
  () => store.clothes.filter((c) => c.favorite).length,
);
const today = computed(
  () =>
    generateOutfits(store.clothes, {
      occasion: "Hằng ngày",
      style: "Tối giản",
      season: "Quanh năm",
      seed: new Date().getDate(),
    })[0],
);
const dateLabel = new Intl.DateTimeFormat("vi-VN", {
  weekday: "long",
  day: "numeric",
  month: "long",
}).format(new Date());
</script>
<template>
  <section class="page-intro">
    <div>
      <div class="eyebrow">KHÔNG GIAN CỦA BẠN</div>
      <h1>Mỗi ngày, một chút <em>phong cách.</em></h1>
      <p>Yêu những gì bạn có. Mặc theo cách của mình.</p>
    </div>
    <span class="date-label">{{ dateLabel }}</span>
  </section>
  <section class="hero-panel">
    <div class="hero-copy">
      <span class="pill"><Leaf :size="14" />Ít hơn, nhưng ý nghĩa hơn</span>
      <h2>Một tủ đồ gọn gàng.<br />Vô vàn <em>cảm hứng.</em></h2>
      <p>
        Khám phá lại những món đồ bạn yêu thích<br class="desktop-break" />
        và tạo nên những kết hợp rất riêng.
      </p>
      <button class="button" @click="ui.openEditor()">
        <Plus :size="18" />{{
          store.clothes.length ? "Thêm món đồ mới" : "Thêm món đồ đầu tiên"
        }}<ArrowUpRight :size="17" />
      </button>
    </div>
    <WardrobeArt /><span class="hero-caption">YOUR WARDROBE, REIMAGINED.</span>
  </section>
  <div class="stats-grid">
    <div class="stat">
      <span class="stat-icon"><Shirt :size="21" :stroke-width="1.5" /></span>
      <div>
        <span class="stat-number">{{
          store.clothes.length.toString().padStart(2, "0")
        }}</span>
        <p>Món đồ trong tủ</p>
      </div>
      <RouterLink to="/wardrobe" aria-label="Xem tủ đồ"
        ><ArrowUpRight :size="18"
      /></RouterLink>
    </div>
    <div class="stat">
      <span class="stat-icon tan"
        ><Layers3 :size="21" :stroke-width="1.5"
      /></span>
      <div>
        <span class="stat-number">{{
          store.outfits.length.toString().padStart(2, "0")
        }}</span>
        <p>Outfit đã lưu</p>
      </div>
      <RouterLink to="/favorites" aria-label="Xem outfit đã lưu"
        ><ArrowUpRight :size="18"
      /></RouterLink>
    </div>
    <div class="stat">
      <span class="stat-icon rose"
        ><Heart :size="21" :stroke-width="1.5"
      /></span>
      <div>
        <span class="stat-number">{{
          favoriteCount.toString().padStart(2, "0")
        }}</span>
        <p>Món đồ yêu thích</p>
      </div>
      <RouterLink to="/favorites?tab=clothes" aria-label="Xem món đồ yêu thích"
        ><ArrowUpRight :size="18"
      /></RouterLink>
    </div>
  </div>
  <section class="section">
    <div class="section-heading">
      <div>
        <span class="eyebrow">TỪNG MÓN ĐỒ, MỘT CÂU CHUYỆN</span>
        <h2>Khám phá tủ đồ</h2>
      </div>
      <RouterLink class="text-button" to="/wardrobe"
        >Xem tất cả<ArrowUpRight :size="16"
      /></RouterLink>
    </div>
    <div class="category-grid">
      <RouterLink
        v-for="(category, index) in categories"
        :key="category"
        :to="`/wardrobe?category=${encodeURIComponent(category)}`"
        class="category-card"
        ><span class="category-line"
          >{{ (index + 1).toString().padStart(2, "0")
          }}<ChevronRight :size="14" /></span
        ><Shirt
          v-if="index === 0 || index === 4"
          :size="28"
          :stroke-width="1.1"
        /><svg
          v-else-if="index === 1"
          width="29"
          height="29"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M9 4h14l3 24h-8l-2-16-2 16H6L9 4Zm0 5h14"
            stroke="currentColor"
            stroke-width="1.2"
          /></svg
        ><svg
          v-else-if="index === 2 || index === 3"
          width="29"
          height="29"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="m12 4 4 3 4-3 3 8-3 4 7 12H5l7-12-3-4 3-8Zm0 12h8"
            stroke="currentColor"
            stroke-width="1.2"
          /></svg
        ><svg
          v-else-if="index === 5"
          width="29"
          height="29"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="m5 9 7 4 4-3 4 9 8 3v5H4V13l1-4Zm0 13h23M16 16l5-2"
            stroke="currentColor"
            stroke-width="1.2"
          /></svg
        ><svg
          v-else-if="index === 6"
          width="29"
          height="29"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M6 12h20l2 16H4l2-16Zm5 0V8a5 5 0 0 1 10 0v4"
            stroke="currentColor"
            stroke-width="1.2"
          /></svg
        ><svg
          v-else
          width="29"
          height="29"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
        >
          <circle
            cx="16"
            cy="18"
            r="10"
            stroke="currentColor"
            stroke-width="1.2"
          />
          <path
            d="m12 9-2-5h12l-2 5m-4-5 4 5m-4-5-4 5"
            stroke="currentColor"
            stroke-width="1.2"
          /></svg
        ><strong>{{ category }}</strong
        ><span
          >{{ store.clothes.filter((c) => c.category === category).length }} món
          đồ</span
        ></RouterLink
      >
    </div>
  </section>
  <div class="home-columns">
    <section class="section">
      <div class="section-heading">
        <div>
          <span class="eyebrow">CẢM HỨNG MỖI NGÀY</span>
          <h2>Hôm nay mặc gì?</h2>
        </div>
        <Sparkles :size="21" :stroke-width="1.3" />
      </div>
      <OutfitCard v-if="today" :outfit="today" compact />
      <div v-else class="inspiration-panel">
        <span class="round-icon"
          ><Sparkles :size="26" :stroke-width="1.2"
        /></span>
        <h3>Phong cách bắt đầu từ bạn</h3>
        <p>
          Thêm những món đồ đầu tiên, mình sẽ giúp bạn tìm ra cách kết hợp mới
          từ chính tủ đồ của bạn.
        </p>
        <RouterLink class="text-button" to="/style"
          >Khám phá phối đồ<ArrowUpRight :size="16" /></RouterLink
        ><span class="inspiration-number">01 / INSPIRATION</span>
      </div>
    </section>
    <section class="section">
      <div class="section-heading">
        <div>
          <span class="eyebrow">CHÀO ĐÓN NHỮNG ĐIỀU MỚI</span>
          <h2>Mới thêm gần đây</h2>
        </div>
        <button
          class="icon-button outlined"
          aria-label="Thêm món đồ"
          @click="ui.openEditor()"
        >
          <Plus :size="18" />
        </button>
      </div>
      <div v-if="store.clothes.length" class="clothing-grid mini-grid">
        <ClothingCard
          v-for="item in store.clothes.slice(0, 2)"
          :key="item.id"
          :item="item"
          @edit="ui.openEditor"
        />
      </div>
      <EmptyState
        v-else
        title="Tủ đồ đang chờ bạn"
        description="Một chiếc áo yêu thích là khởi đầu hoàn hảo."
        action="Thêm món đồ"
        @action="ui.openEditor()"
      />
    </section>
  </div>
  <section v-if="store.outfits.length" class="section">
    <div class="section-heading">
      <h2>Những kết hợp đã lưu</h2>
      <RouterLink to="/favorites" class="text-button"
        >Xem tất cả<ArrowUpRight :size="16"
      /></RouterLink>
    </div>
    <div class="outfit-grid">
      <OutfitCard
        v-for="outfit in store.outfits.slice(0, 2)"
        :key="outfit.id"
        :outfit="outfit"
        compact
      />
    </div>
  </section>
  <div class="quiet-footer">
    <Leaf :size="15" /><span>Mặc đẹp hơn từ những gì bạn đã có.</span
    ><span class="footer-wordmark">MY WARDROBE</span>
  </div>
</template>
