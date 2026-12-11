<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from "vue";
import type { Outfit } from "../types";
import { useWardrobe } from "../stores/wardrobe";
import { aiEnabled, aiModel, currentProvider } from "../services/ai/session";
import { refineOutfit, refinementImages } from "../services/ai/refineOutfit";
import OutfitCard from "./OutfitCard.vue";
import RefinementDialog from "./RefinementDialog.vue";
import type { RefinementPreferences } from "../services/ai/types";
import { AiError } from "../services/ai/errors";

const props = defineProps<{ outfit: Outfit; saved?: boolean }>();
const emit = defineEmits<{
  update: [outfit: Outfit];
  aiSwap: [swap: { outfit: Outfit; itemId: string }];
}>();
const store = useWardrobe();
const refined = ref<Outfit>(),
  version = ref<"original" | "refined">("original"),
  preview = ref(false),
  preferences = ref<RefinementPreferences>({
    ...(props.outfit.ai?.refinementOptions ?? {
      goal: "fashion",
      customRequest: "",
      keepAnchor: true,
    }),
  }),
  busy = ref(false),
  error = ref(""),
  progress = ref(""),
  cacheHit = ref(false),
  serverFailure = ref(false),
  retryAt = ref(0),
  clockNow = ref(Date.now()),
  elapsed = ref(0);
const retrySeconds = computed(() =>
  Math.max(0, Math.ceil((retryAt.value - clockNow.value) / 1000)),
);
const active = computed(() =>
  version.value === "refined" && refined.value ? refined.value : props.outfit,
);
const images = computed(() => refinementImages(props.outfit, store.clothes));
const result = computed(() => refined.value?.ai?.refinement);
let controller: AbortController | undefined,
  generation = 0,
  startedAt = 0;
const timer = setInterval(() => {
  clockNow.value = Date.now();
  if (busy.value) elapsed.value = (performance.now() - startedAt) / 1000;
}, 500);
function stop() {
  generation++;
  controller?.abort();
  busy.value = false;
  progress.value = "";
}
function cancel() {
  stop();
  error.value = "Đã hủy phân tích nâng cao. Bản gốc vẫn được giữ.";
}
function reset() {
  stop();
  refined.value = undefined;
  version.value = "original";
  preview.value = false;
  error.value = "";
  serverFailure.value = false;
  retryAt.value = 0;
}
watch(() => JSON.stringify(props.outfit), reset);
watch(
  () => JSON.stringify(store.clothes.map((c) => [c.id, c.updatedAt, c.aiCrop])),
  reset,
);
onBeforeUnmount(() => {
  stop();
  clearInterval(timer);
});
function open() {
  if (busy.value || retrySeconds.value > 0 || !aiEnabled.value) return;
  preview.value = true;
  error.value = "";
}
async function analyze(selected: RefinementPreferences, bypass: boolean) {
  if (busy.value || retrySeconds.value > 0) return;
  preferences.value = { ...selected };
  preview.value = false;
  const current = ++generation;
  busy.value = true;
  error.value = "";
  serverFailure.value = false;
  retryAt.value = 0;
  startedAt = performance.now();
  elapsed.value = 0;
  controller = new AbortController();
  const imageIds = images.value.map((c) => c.id);
  try {
    const response = await refineOutfit(
      props.outfit,
      currentProvider(),
      aiModel.value,
      {
        consentedImageIds: imageIds,
        preferences: selected,
        bypassCache: bypass,
        signal: controller.signal,
        onProgress: (message) => {
          if (current === generation) progress.value = message;
        },
      },
    );
    if (current !== generation) return;
    refined.value = response.outfit;
    cacheHit.value = response.cacheHit;
    version.value = "refined";
    preview.value = false;
  } catch (e) {
    if (current === generation) {
      if (e instanceof AiError && e.kind === "server") {
        serverFailure.value = true;
        retryAt.value = e.retryAt ?? 0;
        clockNow.value = Date.now();
      }
      error.value =
        e instanceof Error
          ? e.message
          : "Không phân tích được outfit. Bản gốc vẫn được giữ.";
    }
  } finally {
    if (current === generation) {
      busy.value = false;
      progress.value = "";
    }
  }
}
</script>
<template>
  <div class="refinable-outfit">
    <div
      v-if="refined"
      class="segment-tabs outfit-versions"
      aria-label="Phiên bản outfit"
    >
      <button
        :class="{ active: version === 'original' }"
        :aria-pressed="version === 'original'"
        @click="version = 'original'"
      >
        Bản gốc
      </button>
      <button
        :class="{ active: version === 'refined' }"
        :aria-pressed="version === 'refined'"
        @click="version = 'refined'"
      >
        Nâng cao
      </button>
    </div>
    <OutfitCard
      :key="active.id"
      :outfit="active"
      :saved="saved && store.outfits.some((o) => o.id === active.id)"
      :hide-ai-swap="saved"
      @update="emit('update', $event)"
      @ai-swap="emit('aiSwap', { outfit: active, itemId: $event })"
    />
    <section v-if="outfit.ai?.requestContext" class="refinement-panel">
      <button
        class="button secondary"
        :disabled="busy || !aiEnabled || retrySeconds > 0"
        @click="open"
      >
        {{
          retrySeconds > 0
            ? `Thử lại sau ${retrySeconds} giây`
            : serverFailure
              ? "Thử lại phân tích nâng cao"
              : refined
                ? "Phân tích lại"
                : "Phân tích nâng cao"
        }}
      </button>
      <p v-if="serverFailure && retrySeconds > 0" class="helper" role="status">
        Máy chủ yêu cầu chờ trước khi thử lại. Hết thời gian chờ, bạn cần mở lại
        và xác nhận gửi ảnh; ứng dụng không tự gọi AI.
      </p>
      <p v-if="!aiEnabled" class="helper">
        Bật AI trong Cài đặt để phân tích outfit này.
      </p>
      <RefinementDialog
        v-if="preview"
        :outfit="outfit"
        :items="store.clothes.filter((c) => outfit.clothingIds.includes(c.id))"
        :images="images"
        :preferences="preferences"
        :reanalyze="!!refined"
        @cancel="preview = false"
        @submit="analyze"
      />
      <p v-if="busy" role="status">
        {{ progress }} · {{ elapsed.toFixed(1) }} giây
        <button class="text-button" @click="cancel">
          Hủy phân tích nâng cao
        </button>
      </p>
      <p v-if="error" role="alert" class="inline-error">
        {{ error }}<span> Bản gốc và các outfit khác vẫn được giữ.</span>
      </p>
      <p v-if="cacheHit && result" class="helper refinement-cache">
        Kết quả nâng cao từ cache — không gọi API.
      </p>
      <p v-if="result" class="helper">
        Chọn Bản gốc / Nâng cao rồi nhấn Lưu outfit ở bản bạn thích. Bản gốc
        luôn được giữ riêng.
      </p>
    </section>
  </div>
</template>
