<script setup lang="ts">
import { computed, ref, onBeforeUnmount, watch } from "vue";
import { applyAnalysisToDraft } from "../services/ai/profiles";
import { analyzeClothing } from "../services/ai/clothingAnalysis";
import { aiEnabled, aiModel, currentProvider } from "../services/ai/session";
import { imageHash, thumbnail } from "../services/ai/images";
import type { Clothing } from "../types";
import type { AnalysisMetadata } from "../services/ai/types";
const props = defineProps<{
  items: Clothing[];
  selected: number;
  existing?: boolean;
}>();
const emit = defineEmits<{ dirty: []; busy: [value: boolean] }>();
const busy = ref(false),
  progress = ref(""),
  error = ref(""),
  results = ref<{ id: string; hash: string; analysis: AnalysisMetadata }[]>([]),
  controller = ref<AbortController>(),
  force = ref(false),
  reviewed = ref(false),
  cropPreview = ref("");
const current = computed(() => props.items[props.selected]);
const region = computed(
  () => current.value?.aiCrop ?? { x: 0, y: 0, width: 100, height: 100 },
);
let previewJob = 0;
watch(
  () => [
    current.value?.id,
    current.value?.image,
    current.value?.processedImage,
    JSON.stringify(current.value?.aiCrop),
  ],
  async () => {
    reviewed.value = false;
    const job = ++previewJob,
      c = current.value;
    if (!c) {
      cropPreview.value = "";
      return;
    }
    try {
      const result = await thumbnail(
        c.processedImage ?? c.image,
        c.id,
        320,
        c.aiCrop,
      );
      if (job === previewJob)
        cropPreview.value = `data:image/jpeg;base64,${result.data}`;
    } catch {
      if (job === previewJob) cropPreview.value = "";
    }
  },
  { immediate: true },
);
function crop(field: "x" | "y" | "width" | "height", value: string) {
  if (!current.value) return;
  const next = { ...region.value, [field]: Number(value) };
  next.width = Math.min(next.width, 100 - next.x);
  next.height = Math.min(next.height, 100 - next.y);
  current.value.aiCrop = next;
  emit("dirty");
}
const pending = computed(() => results.value[0]);
onBeforeUnmount(() => {
  previewJob++;
  controller.value?.abort();
});
watch(aiEnabled, (enabled) => {
  if (!enabled) controller.value?.abort();
});
async function analyze(batch = false) {
  error.value = "";
  if (!reviewed.value) {
    error.value = "Hãy kiểm tra vùng ảnh trước khi gửi AI.";
    return;
  }
  results.value = [];
  const items = batch
    ? props.items.slice(0, 5)
    : [props.items[props.selected]!];
  if (!items[0]) return;
  try {
    const provider = currentProvider();
    controller.value = new AbortController();
    busy.value = true;
    emit("busy", true);
    for (let i = 0; i < items.length; i++) {
      if (controller.value.signal.aborted) break;
      const item = items[i]!;
      progress.value = `Đang phân tích ${i + 1}/${items.length} · ${item.name}`;
      const analysis = await analyzeClothing(
        item.processedImage ?? item.image,
        provider,
        aiModel.value,
        controller.value.signal,
        force.value,
        item.aiCrop ? { ...item.aiCrop } : undefined,
      );
      results.value.push({ id: item.id, hash: analysis.imageHash, analysis });
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : "Không phân tích được ảnh.";
  } finally {
    busy.value = false;
    emit("busy", false);
    progress.value = "";
  }
}
async function apply() {
  const result = pending.value;
  if (!result) return;
  const item = props.items.find((i) => i.id === result.id);
  if (
    !item ||
    (await imageHash(item.processedImage ?? item.image)) !== result.hash ||
    JSON.stringify(item.aiCrop ?? null) !==
      JSON.stringify(result.analysis.crop ?? null)
  ) {
    error.value = "Ảnh hoặc vùng cắt đã thay đổi. Hãy phân tích lại ảnh mới.";
    results.value.shift();
    return;
  }
  await applyAnalysisToDraft(item, result.analysis, props.existing);
  emit("dirty");
  results.value.shift();
}
</script>
<template>
  <section class="ai-analysis">
    <h3>Hiểu món đồ bằng AI</h3>
    <p class="helper">
      Chỉ gửi ảnh món đang chọn, hoặc tối đa 5 ảnh trong lượt batch. Cắt bỏ
      người và nền riêng tư trước khi phân tích.
    </p>
    <p v-if="!aiEnabled" class="helper">
      Bật AI trong Cài đặt để sử dụng. Bạn vẫn có thể nhập thủ công.
    </p>
    <details v-if="current" class="ai-crop">
      <summary>Cắt vùng ảnh gửi AI (không đổi ảnh gốc)</summary>
      <p class="helper">
        Chọn vùng chỉ có món đồ, loại người và nền riêng tư. Với batch, kiểm tra
        vùng ảnh của từng món trước khi xác nhận.
      </p>
      <div class="crop-fields">
        <label
          v-for="(label, field) in {
            x: 'Từ trái (%)',
            y: 'Từ trên (%)',
            width: 'Chiều rộng (%)',
            height: 'Chiều cao (%)',
          }"
          :key="field"
          >{{ label
          }}<input
            type="number"
            :min="field === 'x' || field === 'y' ? 0 : 1"
            :max="field === 'x' || field === 'y' ? 99 : 100"
            :value="region[field]"
            :disabled="busy"
            @change="crop(field, ($event.target as HTMLInputElement).value)"
        /></label>
      </div>
      <img
        v-if="cropPreview"
        :src="cropPreview"
        alt="Vùng ảnh sẽ gửi AI"
        class="ai-crop-preview"
      />
    </details>
    <label class="checkbox-label helper"
      ><input v-model="reviewed" type="checkbox" :disabled="busy" />Tôi đã kiểm
      tra vùng ảnh của các món sẽ gửi, chỉ có quần áo, không có người hay nền
      riêng tư.</label
    >
    <div class="button-row">
      <button
        type="button"
        class="button secondary"
        :disabled="!aiEnabled || busy || !items.length || !reviewed"
        @click="analyze()"
      >
        AI phân tích ảnh</button
      ><button
        v-if="items.length > 1"
        type="button"
        class="text-button"
        :disabled="!aiEnabled || busy || !reviewed"
        @click="analyze(true)"
      >
        Phân tích batch (tối đa 5)
      </button>
    </div>
    <label class="checkbox-label helper"
      ><input v-model="force" type="checkbox" :disabled="busy" />Phân tích lại,
      bỏ qua cache</label
    >
    <p v-if="busy" role="status">
      {{ progress
      }}<button type="button" class="text-button" @click="controller?.abort()">
        Hủy phân tích
      </button>
    </p>
    <p v-if="error" role="alert" class="inline-error">{{ error }}</p>
    <div v-if="pending" class="analysis-preview">
      <h4>
        Kết quả AI · {{ Math.round(pending.analysis.data.confidence * 100) }}%
        tự đánh giá
      </h4>
      <p class="helper">
        Đây là ước lượng của model, chưa được đo độ chính xác. Áp dụng để chỉnh
        sửa trong form, rồi lưu khi bạn đã kiểm tra.
      </p>
      <label
        >Tên trang phục<input
          v-model="pending.analysis.data.name"
          maxlength="120"
      /></label>
      <p>{{ pending.analysis.data.description }}</p>
      <dl>
        <dt>Danh mục</dt>
        <dd>
          {{ pending.analysis.data.category }} ·
          {{ pending.analysis.data.subcategory }}
        </dd>
        <dt>Màu / họa tiết</dt>
        <dd>
          {{ pending.analysis.data.color }} /
          {{ pending.analysis.data.secondaryColor || "Không có" }} ·
          {{ pending.analysis.data.pattern }}
        </dd>
        <dt>Chất liệu ước tính</dt>
        <dd>{{ pending.analysis.data.material }}</dd>
        <dt>Kiểu / form / độ dài</dt>
        <dd>
          {{ pending.analysis.data.cut }} · {{ pending.analysis.data.fit }} ·
          {{ pending.analysis.data.length }}
        </dd>
        <dt>Cổ / tay</dt>
        <dd>
          {{ pending.analysis.data.neckline }} ·
          {{ pending.analysis.data.sleeves }}
        </dd>
        <dt>Phong cách / mùa / hoàn cảnh</dt>
        <dd>
          {{ pending.analysis.data.styles.join(", ") }} ·
          {{ pending.analysis.data.seasons.join(", ") }} ·
          {{ pending.analysis.data.occasions.join(", ") }}
        </dd>
        <dt>Điểm nổi bật</dt>
        <dd>{{ pending.analysis.data.highlights.join("; ") }}</dd>
      </dl>
      <div class="button-row">
        <button type="button" class="button" @click="apply">
          Áp dụng vào form để chỉnh sửa</button
        ><button type="button" class="text-button" @click="results.shift()">
          Bỏ kết quả
        </button>
      </div>
    </div>
  </section>
</template>
