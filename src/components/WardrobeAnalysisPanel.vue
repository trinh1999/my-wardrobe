<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from "vue";
import { useWardrobe } from "../stores/wardrobe";
import { aiEnabled, currentProvider } from "../services/ai/session";
import {
  AI_MODELS,
  type AiModel,
  type AnalysisJob,
  type SmartClothingProfile,
} from "../services/ai/types";
import { ensureProfiles } from "../services/ai/profiles";
import {
  createAnalysisJob,
  loadAnalysisJob,
  retryAnalysisErrors,
  runAnalysisJob,
} from "../services/ai/analysisQueue";
import { toPlainData } from "../services/cloneable";
import { friendlyError } from "../services/database";
const store = useWardrobe(),
  profiles = ref<SmartClothingProfile[]>([]),
  job = ref<AnalysisJob>(),
  selected = ref<string[]>([]),
  reviewed = ref(false),
  busy = ref(false),
  loadingProfiles = ref(true),
  error = ref(""),
  model = ref<AiModel>(AI_MODELS[0]),
  now = ref(Date.now());
let controller: AbortController | undefined,
  stopState: "paused" | "cancelled" = "paused",
  alive = true;
const timer = setInterval(() => (now.value = Date.now()), 1000);
onBeforeUnmount(() => {
  alive = false;
  clearInterval(timer);
  stopState = "paused";
  controller?.abort();
});
const ready = computed(
    () => profiles.value.filter((p) => p.status === "ready").length,
  ),
  stale = computed(
    () => profiles.value.filter((p) => p.status === "stale").length,
  ),
  done = computed(
    () => job.value?.tasks.filter((t) => t.state === "done").length ?? 0,
  ),
  failures = computed(() => job.value?.tasks.filter((t) => t.error) ?? []),
  cooling = computed(
    () => !!job.value?.notBefore && job.value.notBefore > now.value,
  );
async function refresh() {
  profiles.value = await ensureProfiles(
    await import("../services/database").then((m) => m.db.clothes.toArray()),
  );
}
onMounted(async () => {
  try {
    await store.refresh();
    await refresh();
    job.value = await loadAnalysisJob();
    if (job.value) model.value = job.value.model;
  } catch (e) {
    error.value = friendlyError(e);
  } finally {
    loadingProfiles.value = false;
  }
});
function toggle(id: string) {
  selected.value = selected.value.includes(id)
    ? selected.value.filter((x) => x !== id)
    : [...selected.value, id];
}
async function start(all = false) {
  if (
    !reviewed.value ||
    !aiEnabled.value ||
    busy.value ||
    loadingProfiles.value
  )
    return;
  busy.value = true;
  error.value = "";
  try {
    await refresh();
    if (!alive) return;
    const ids = all
      ? profiles.value.filter((p) => p.status !== "ready").map((p) => p.id)
      : selected.value;
    if (!ids.length) {
      error.value = "Không có món cần phân tích trong lựa chọn này.";
      return;
    }
    job.value = await createAnalysisJob(ids, model.value);
    await resume();
  } catch (e) {
    error.value = friendlyError(e);
  } finally {
    busy.value = false;
  }
}
async function resume(retry = false) {
  if (!job.value || !reviewed.value || !aiEnabled.value) return;
  error.value = "";
  busy.value = true;
  stopState = "paused";
  controller = new AbortController();
  try {
    let current = toPlainData(job.value);
    if (retry) current = await retryAnalysisErrors(current);
    job.value = await runAnalysisJob(
      current,
      currentProvider(current.model),
      controller.signal,
      (updated) => {
        if (alive) job.value = updated;
      },
      () => stopState,
    );
    await store.refresh();
    await refresh();
  } catch (e) {
    error.value = friendlyError(e);
  } finally {
    busy.value = false;
  }
}
function stop(cancel = false) {
  stopState = cancel ? "cancelled" : "paused";
  controller?.abort();
}
</script>
<template>
  <section class="settings-card wardrobe-analysis">
    <h2>AI phân tích tủ đồ</h2>
    <p>
      Đã phân tích {{ ready }}/{{ store.clothes.length }} món. AI vẫn phối được
      toàn bộ tủ bằng thông tin hiện có.
    </p>
    <p class="helper">
      Có hồ sơ: {{ profiles.length }} · Chưa phân tích AI:
      {{ profiles.filter((p) => p.status === "manual").length }} · Cần cập nhật:
      {{ stale }} · Lỗi lượt này: {{ failures.length }}
    </p>
    <p class="helper">
      Mỗi request chỉ gửi 1 ảnh đã cắt và thu nhỏ. Hồ sơ/checkpoint lưu sau từng
      món; đóng trang sẽ dừng, không chạy nền khi PWA đã đóng. Không ghi đè
      tên/style và thông tin bạn đã xác nhận.
    </p>
    <label
      >Model phân tích ảnh<select v-model="model" :disabled="busy">
        <option v-for="value in AI_MODELS" :key="value">{{ value }}</option>
      </select></label
    >
    <details>
      <summary>Chọn món cần phân tích ({{ selected.length }} đã chọn)</summary>
      <div class="analysis-item-list">
        <label
          v-for="item in store.clothes.slice(0, 500)"
          :key="item.id"
          class="checkbox-label"
          ><input
            type="checkbox"
            :disabled="busy"
            :checked="selected.includes(item.id)"
            @change="toggle(item.id)"
          />{{ item.name }}</label
        >
      </div>
      <p v-if="store.clothes.length > 500" class="helper">
        Hiển thị 500 món đầu; nút phân tích toàn bộ vẫn xét tất cả món chưa có
        hồ sơ hợp lệ.
      </p>
    </details>
    <label class="checkbox-label"
      ><input v-model="reviewed" type="checkbox" :disabled="busy" />Tôi đồng ý
      gửi lần lượt ảnh của các món được chọn, đã kiểm tra vùng cắt chỉ có món đồ
      và lưu ý Free Tier.</label
    >
    <div class="button-row">
      <button
        class="button secondary"
        :disabled="
          busy || loadingProfiles || !aiEnabled || !reviewed || !selected.length
        "
        @click="start()"
      >
        Phân tích món đã chọn</button
      ><button
        class="button secondary"
        :disabled="
          busy ||
          loadingProfiles ||
          !aiEnabled ||
          !reviewed ||
          ready === store.clothes.length
        "
        @click="start(true)"
      >
        Phân tích toàn bộ món chưa có hồ sơ hợp lệ
      </button>
    </div>
    <p v-if="!aiEnabled" class="helper">
      Bật AI cho phiên này ở phần cấu hình bên trên trước khi gửi ảnh.
    </p>
    <div v-if="job" class="analysis-checkpoint">
      <p role="status">
        Checkpoint: {{ done }}/{{ job.tasks.length }} món hoàn tất ·
        {{
          job.state === "running"
            ? "Đang phân tích"
            : job.state === "quota"
              ? "Đã dừng vì quota"
              : job.state === "complete"
                ? "Hoàn tất"
                : job.state === "cancelled"
                  ? "Đã hủy lượt"
                  : "Đã tạm dừng"
        }}
      </p>
      <p v-if="busy" class="helper">
        Đang xử lý
        {{
          store.clothes.find(
            (c) => c.id === job?.tasks.find((t) => t.state === "pending")?.id,
          )?.name ?? "checkpoint"
        }}
        · tuần tự một ảnh mỗi request.
      </p>
      <p v-if="job.notBefore" class="helper">
        Có thể thử tiếp từ
        {{ new Date(job.notBefore).toLocaleString("vi-VN") }}. Nếu hết quota
        ngày, chờ quota được cấp lại trong AI Studio; không tự retry.
      </p>
      <div class="button-row">
        <template v-if="busy"
          ><button class="text-button" @click="stop()">
            Tạm dừng phân tích</button
          ><button class="text-button" @click="stop(true)">
            Hủy lượt phân tích
          </button></template
        ><template v-else
          ><button
            class="button secondary"
            :disabled="
              !aiEnabled ||
              !reviewed ||
              cooling ||
              !job.tasks.some((t) => t.state === 'pending')
            "
            @click="resume()"
          >
            Tiếp tục từ checkpoint</button
          ><button
            class="text-button"
            :disabled="!aiEnabled || !reviewed || cooling || !failures.length"
            @click="resume(true)"
          >
            Thử lại món lỗi
          </button></template
        >
      </div>
      <ul class="analysis-errors">
        <li v-for="task in failures" :key="task.id">
          {{ store.clothes.find((c) => c.id === task.id)?.name ?? task.id }}:
          {{ task.error }}
        </li>
      </ul>
    </div>
    <p v-if="error" role="alert" class="inline-error">{{ error }}</p>
  </section>
</template>
