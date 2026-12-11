<script setup lang="ts">
import { ref, onMounted, computed } from "vue";
import { X } from "@lucide/vue";
import type { Clothing, Outfit } from "../types";
import type { RefinementPreferences } from "../services/ai/types";
import {
  refinementGoals,
  normalizeRefinement,
} from "../services/ai/refinementGoals";
import AiThumbnail from "./AiThumbnail.vue";
import ItemImage from "./ItemImage.vue";
const props = defineProps<{
  outfit: Outfit;
  items: Clothing[];
  images: Clothing[];
  preferences: RefinementPreferences;
  reanalyze: boolean;
}>();
const emit = defineEmits<{
  cancel: [];
  submit: [preferences: RefinementPreferences, bypass: boolean];
}>();
const dialog = ref<HTMLDialogElement>(),
  goal = ref(props.preferences.goal),
  customRequest = ref(props.preferences.customRequest),
  keepAnchor = ref(props.preferences.keepAnchor),
  consent = ref(false),
  bypass = ref(props.reanalyze),
  error = ref(""),
  submitting = ref(false);
const customEmpty = computed(
  () => goal.value === "custom" && !customRequest.value.trim(),
);
onMounted(() => dialog.value?.showModal());
function submit() {
  if (!consent.value || submitting.value) return;
  try {
    const prefs = normalizeRefinement({
      goal: goal.value,
      customRequest: customRequest.value,
      keepAnchor: keepAnchor.value,
    });
    submitting.value = true;
    emit("submit", prefs, bypass.value);
  } catch (e) {
    error.value =
      e instanceof Error ? e.message : "Yêu cầu nâng cao không hợp lệ.";
  }
}
</script>
<template>
  <dialog
    ref="dialog"
    class="refinement-dialog"
    aria-labelledby="refinement-dialog-title"
    @cancel.prevent="emit('cancel')"
  >
    <div class="refinement-dialog-heading">
      <h2 id="refinement-dialog-title">AI hoàn thiện outfit</h2>
      <button
        class="icon-button"
        aria-label="Đóng xác nhận"
        @click="emit('cancel')"
      >
        <X :size="20" />
      </button>
    </div>
    <div class="refinement-mini-moodboard">
      <ItemImage v-for="item in items" :key="item.id" :item="item" contain />
    </div>
    <p>{{ outfit.name }}</p>
    <fieldset class="refinement-goals">
      <legend>Bạn muốn cải thiện điều gì?</legend>
      <label
        v-for="option in refinementGoals"
        :key="option.id"
        :class="{ selected: goal === option.id }"
        ><input
          v-model="goal"
          type="radio"
          name="refinement-goal"
          :value="option.id"
        /><span
          ><strong>{{ option.title }}</strong
          ><small>{{ option.description }}</small></span
        ></label
      >
    </fieldset>
    <label
      >Yêu cầu bổ sung<textarea
        v-model="customRequest"
        maxlength="1000"
        rows="3"
        placeholder="Trẻ trung hơn, không muốn sơ vin… Áp dụng cho mọi mục tiêu."
      />
    </label>
    <p v-if="customEmpty" class="helper">
      Theo yêu cầu riêng cần có nội dung trước khi gửi.
    </p>
    <label class="checkbox-label"
      ><input v-model="keepAnchor" type="checkbox" />Giữ nguyên món chủ
      đạo</label
    >
    <p class="helper">
      Giữ snapshot yêu cầu phối đồ ban đầu. Không suy diễn đặc điểm cơ thể; bạn
      có thể nêu sở thích hoặc điều cần tránh.
    </p>
    <h3>Ảnh sẽ gửi tới Gemini · {{ images.length }}/6 ảnh</h3>
    <div class="refinement-images">
      <figure v-for="item in images" :key="item.id">
        <AiThumbnail :item="item" />
        <figcaption>{{ item.name }}</figcaption>
      </figure>
    </div>
    <p class="helper">
      Chỉ gửi ảnh của outfit này theo vùng cắt hiện tại. Món ngoài giới hạn và
      món thay thế dùng hồ sơ; không tự gọi thêm request ảnh.
    </p>
    <label class="checkbox-label"
      ><input v-model="consent" type="checkbox" />Tôi đồng ý gửi các ảnh hiển
      thị ở trên. Tôi đã kiểm tra vùng cắt chỉ có món đồ, không có người hay nền
      riêng tư.</label
    >
    <label v-if="reanalyze" class="checkbox-label"
      ><input v-model="bypass" type="checkbox" />Bỏ qua cache, yêu cầu AI phân
      tích lại</label
    >
    <p v-if="error" role="alert" class="inline-error">{{ error }}</p>
    <div class="button-row refinement-dialog-actions">
      <button class="button secondary" @click="emit('cancel')">Hủy</button
      ><button
        class="button"
        :disabled="!consent || customEmpty || submitting"
        @click="submit"
      >
        AI hoàn thiện outfit
      </button>
    </div>
  </dialog>
</template>
