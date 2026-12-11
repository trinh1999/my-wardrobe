<script setup lang="ts">
import { ref, watch, computed, onBeforeUnmount, nextTick } from "vue";
import { useRoute } from "vue-router";
import { Sparkles, RefreshCw } from "@lucide/vue";
import { styles, seasons, occasions, type Outfit } from "../types";
import { useWardrobe } from "../stores/wardrobe";
import { useUi } from "../stores/ui";
import { generateOutfits } from "../services/recommendation";
import { styleOutfits } from "../services/ai/outfitStylist";
import { aiEnabled, aiModel, currentProvider } from "../services/ai/session";
import type { StylistOptions, StylistDiagnostics } from "../services/ai/types";
import RefinableOutfit from "../components/RefinableOutfit.vue";
import EmptyState from "../components/EmptyState.vue";
const store = useWardrobe(),
  ui = useUi(),
  route = useRoute();
const mode = ref<"offline" | "ai">(aiEnabled.value ? "ai" : "offline"),
  creativity = ref<StylistOptions["creativity"]>("Thời trang"),
  diagnostics = ref<StylistDiagnostics>(),
  warning = ref(""),
  elapsed = ref(0),
  anchorId = ref(String(route.query.anchor ?? "")),
  occasion = ref("Hằng ngày"),
  style = ref("Tối giản"),
  season = ref("Quanh năm"),
  weather = ref(""),
  request = ref(""),
  results = ref<Outfit[]>([]),
  generating = ref(false),
  generated = ref(false),
  seed = ref(0),
  error = ref(""),
  explanation = ref(""),
  progress = ref("");
let controller: AbortController | undefined,
  job = 0;
const options = computed<StylistOptions>(() => ({
  mode: "text",
  creativity: creativity.value,
  anchorId: anchorId.value || undefined,
  occasion: occasion.value,
  style: style.value,
  season: season.value,
  weather: weather.value,
  request: request.value,
}));
const readyCount = computed(
  () =>
    diagnostics.value?.ready ??
    store.clothes.filter((c) => c.profile?.status === "ready").length,
);
let startedAt = 0;
const elapsedTimer = setInterval(() => {
  if (generating.value) elapsed.value = (performance.now() - startedAt) / 1000;
}, 500);
onBeforeUnmount(() => {
  job++;
  controller?.abort();
  clearInterval(elapsedTimer);
});
function cancel() {
  job++;
  controller?.abort();
  generating.value = false;
  progress.value = "";
  error.value = "Đã hủy yêu cầu AI.";
}
async function generate(
  swap?: { outfit: Outfit; itemId: string; targetId?: string },
  bypass = false,
) {
  const current = ++job;
  error.value = "";
  explanation.value = "";
  generating.value = true;
  startedAt = performance.now();
  elapsed.value = 0;
  warning.value = "";
  try {
    if (mode.value === "offline") {
      results.value = generateOutfits(store.clothes, {
        ...options.value,
        seed: seed.value++,
      });
      explanation.value = results.value.length
        ? "Các kết hợp vượt ngưỡng chất lượng và đủ phần chính."
        : "Chưa có outfit đạt ngưỡng chất lượng. Cần áo + quần/váy hoặc đầm phù hợp; hãy kiểm tra mùa, phong cách và hoàn cảnh.";
    } else {
      controller = new AbortController();
      const response = await styleOutfits(
        store.clothes,
        {
          ...options.value,
          ...(swap?.outfit.ai?.requestContext ?? {}),
          bypassCache: bypass || !!swap,
          replacement: swap,
          previousIds: results.value.map((o) => o.clothingIds),
        },
        currentProvider(),
        aiModel.value,
        controller.signal,
        (message) => {
          if (current === job) progress.value = message;
        },
        (value) => {
          if (current === job) diagnostics.value = value;
        },
      );
      if (current !== job) return;
      results.value = swap
        ? results.value.map((o) =>
            o.id === (swap.targetId ?? swap.outfit.id)
              ? (response.outfits[0] ?? o)
              : o,
          )
        : response.outfits;
      explanation.value = response.explanation;
      warning.value = response.warning;
      diagnostics.value = response.diagnostics;
    }
    generated.value = true;
  } catch (e) {
    if (current === job)
      error.value = e instanceof Error ? e.message : "Không tạo được bản phối.";
  } finally {
    if (current === job) {
      generating.value = false;
      progress.value = "";
    }
  }
}
function reset() {
  job++;
  controller?.abort();
  generating.value = false;
  results.value = [];
  generated.value = false;
  error.value = "";
  explanation.value = "";
  diagnostics.value = undefined;
  warning.value = "";
}
watch(
  () => JSON.stringify(store.clothes.map((c) => [c.id, c.updatedAt])),
  () => {
    reset();
    if (!store.clothes.some((c) => c.id === anchorId.value))
      anchorId.value = "";
  },
);
// Form edits apply to the next request; existing outfits retain their own snapshot.
watch([mode, aiEnabled], reset);
async function fallback() {
  mode.value = "offline";
  await nextTick();
  await generate();
}
function update(outfit: Outfit) {
  results.value = results.value.map((o) => (o.id === outfit.id ? outfit : o));
}
</script>
<template>
  <section class="page-intro">
    <div>
      <span class="eyebrow">CẢM HỨNG TỪ CHÍNH TỦ ĐỒ</span>
      <h1>Hôm nay, bạn muốn <em>mặc gì?</em></h1>
      <p>Chất lượng hơn số lượng. Cảm hứng từ chính những gì bạn có.</p>
    </div>
  </section>
  <div class="segment-tabs">
    <button :class="{ active: mode === 'ai' }" @click="mode = 'ai'">
      AI Stylist</button
    ><button :class="{ active: mode === 'offline' }" @click="mode = 'offline'">
      Phối nhanh — Offline
    </button>
  </div>
  <section class="styling-panel">
    <div class="styling-heading">
      <span class="round-icon"><Sparkles :size="24" /></span>
      <div>
        <h2>
          {{
            mode !== "offline"
              ? "Stylist cá nhân từ hồ sơ tủ đồ"
              : "Phối nhanh, không cần kết nối"
          }}
        </h2>
        <p>
          {{
            mode !== "offline"
              ? "AI cân nhắc phom dáng, texture, layering và phụ kiện từ hồ sơ."
              : "Thuật toán offline chọn các tổ hợp đủ đồ và vượt ngưỡng chất lượng."
          }}
        </p>
      </div>
    </div>
    <p v-if="mode !== 'offline' && !aiEnabled" class="ai-notice">
      AI chưa bật. <RouterLink to="/settings">Mở Cài đặt AI</RouterLink> để cấu
      hình proxy hoặc BYOK thử nghiệm.
    </p>
    <label v-if="mode !== 'offline'"
      >Bạn muốn mặc như thế nào?<textarea
        v-model="request"
        maxlength="1000"
        rows="3"
        placeholder="Phối đồ đi làm thanh lịch nhưng không quá già…"
      />
    </label>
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
    <label v-if="mode !== 'offline'"
      >Thời tiết nhập thủ công<input
        v-model="weather"
        maxlength="150"
        placeholder="28°C, nắng, có thể mưa nhẹ…"
    /></label>
    <div v-if="mode !== 'offline'" class="profile-coverage">
      <p>
        Đã phân tích {{ readyCount }}/{{ store.clothes.length }} món. AI vẫn có
        thể phối toàn bộ tủ dựa trên thông tin hiện có.
      </p>
      <p class="helper">
        Có thể sử dụng {{ store.clothes.length }} món · Chỉ gửi hồ sơ, không gửi
        ảnh/base64. <RouterLink to="/settings">AI phân tích tủ đồ</RouterLink>
      </p>
      <label
        >Mức độ sáng tạo<select v-model="creativity">
          <option>An toàn</option>
          <option>Thời trang</option>
          <option>Cá tính</option>
        </select></label
      >
    </div>
    <div class="styling-footer">
      <p>
        {{
          mode !== "offline"
            ? "AI dùng context sở thích và lịch sử. Free Tier có thể sử dụng nội dung để cải thiện sản phẩm."
            : "Chế độ offline không gửi ảnh hoặc metadata ra mạng."
        }}
      </p>
      <button
        class="button"
        :disabled="
          !store.clothes.length ||
          generating ||
          (mode !== 'offline' && !aiEnabled)
        "
        @click="generate()"
      >
        <Sparkles :size="18" />{{
          generating
            ? "Đang xử lý…"
            : mode !== "offline"
              ? "AI phối đồ cho tôi"
              : "Gợi ý phối đồ"
        }}
      </button>
    </div>
    <p v-if="generating" role="status">
      {{ progress }} · {{ elapsed.toFixed(1) }} giây
      <button class="text-button" @click="cancel">Hủy phối đồ</button>
    </p>
    <p v-if="error" role="alert" class="inline-error">
      {{ error
      }}<button v-if="mode !== 'offline'" class="text-button" @click="fallback">
        Dùng Phối nhanh — Offline
      </button>
    </p>
  </section>
  <p v-if="warning" class="ai-notice" role="status">{{ warning }}</p>
  <section v-if="diagnostics" class="stylist-diagnostics">
    <p>
      {{
        diagnostics.cacheHit
          ? "Kết quả từ cache — không gọi API"
          : "Yêu cầu AI mới"
      }}
      · {{ diagnostics.included }}/{{ diagnostics.available }} hồ sơ ·
      {{ diagnostics.images }} ảnh ·
      {{ (diagnostics.totalMs / 1000).toFixed(2) }} giây local
    </p>
    <details>
      <summary>Thời gian từng giai đoạn và ngân sách request</summary>
      <dl>
        <template
          v-for="(label, key) in {
            readMs: 'Đọc IndexedDB',
            profilesMs: 'Chuẩn bị hồ sơ',
            resizeMs: 'Resize ảnh',
            serializeMs: 'Serialize',
            apiMs: 'Chờ API',
            parseMs: 'Parse',
            validateMs: 'Validate',
            totalMs: 'Tổng thời gian',
          }"
          :key="key"
          ><dt>{{ label }}</dt>
          <dd>{{ diagnostics[key].toFixed(1) }} ms</dd></template
        >
        <dt>Payload gửi API</dt>
        <dd>{{ diagnostics.payloadBytes }} byte</dd>
        <dt>Token text ước lượng</dt>
        <dd>
          {{ diagnostics.estimatedTokens }} (ước lượng cục bộ, không phải
          tokenizer Google)
        </dd>
      </dl>
    </details>
  </section>
  <p v-if="explanation" class="ai-explanation">{{ explanation }}</p>
  <section v-if="results.length" class="section">
    <div class="section-heading">
      <h2>{{ results.length }} cách kết hợp dành cho bạn</h2>
      <button
        class="text-button"
        :disabled="generating"
        @click="generate(undefined, true)"
      >
        <RefreshCw :size="16" />{{
          mode !== "offline" ? "Yêu cầu AI phối lại" : "Tạo lại"
        }}
      </button>
    </div>
    <div class="outfit-grid">
      <RefinableOutfit
        v-for="outfit in results"
        :key="outfit.id"
        :outfit="outfit"
        @update="update"
        @ai-swap="generate({ ...$event, targetId: outfit.id })"
      />
    </div>
    <p class="helper">
      {{
        mode !== "offline"
          ? "Điểm AI là đánh giá tham khảo của model, không phải độ chính xác đã được đo lường."
          : "Kết quả từ thuật toán offline, không phải kết quả Gemini."
      }}
    </p>
  </section>
  <EmptyState
    v-else-if="!store.clothes.length"
    title="Cảm hứng cần một khởi đầu"
    description="Thêm quần áo vào tủ trước khi phối."
    action="Thêm món đồ"
    @action="ui.openEditor()"
  /><EmptyState
    v-else-if="generated"
    title="Chưa có bản phối phù hợp"
    description="Thêm đồ hoặc điều chỉnh lựa chọn; mình không tạo thêm tổ hợp kém chất lượng chỉ để đủ số lượng."
  />
</template>
