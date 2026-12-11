<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { Heart, Check, Repeat2, Pencil, Trash2, X } from "@lucide/vue";
import type { Outfit } from "../types";
import { useWardrobe } from "../stores/wardrobe";
import {
  replacementCandidates,
  evaluateOutfit,
} from "../services/recommendation";
import { db } from "../services/database";
import { ownedMatches } from "../services/ai/missingItems";
import { saveFeedback } from "../services/ai/outfitStylist";
import ItemImage from "./ItemImage.vue";
import SmartRefinementResult from "./SmartRefinementResult.vue";
import ConfirmDialog from "./ConfirmDialog.vue";
const props = defineProps<{
  outfit: Outfit;
  compact?: boolean;
  saved?: boolean;
  hideAiSwap?: boolean;
}>();
const emit = defineEmits<{
  update: [outfit: Outfit];
  aiSwap: [itemId: string];
}>();
const feedbackReason = ref("");
const feedbackState = ref("");
const aiSwapItem = ref(
  props.outfit.clothingIds.find((id) => id !== props.outfit.ai?.anchorItemId) ??
    "",
);
watch(
  () => props.outfit.id,
  async (id) => {
    const saved = await db.feedback.get(id);
    if (id === props.outfit.id) {
      feedbackState.value = saved?.rating ?? "";
      feedbackReason.value = saved?.reason ?? "";
    }
  },
  { immediate: true },
);
async function feedback(rating: "like" | "dislike") {
  try {
    await saveFeedback(
      props.outfit,
      rating,
      feedbackReason.value,
      store.clothes,
    );
    feedbackState.value = rating;
    store.notify("Đã lưu phản hồi cho lần phối tiếp theo.");
  } catch {
    store.notify("Không lưu được phản hồi.", true);
  }
}
const store = useWardrobe();
const items = computed(() =>
  props.outfit.clothingIds
    .map((id) => store.clothes.find((i) => i.id === id))
    .filter((i) => !!i)
    .sort(
      (a, b) =>
        [
          "Đầm",
          "Áo",
          "Quần",
          "Váy",
          "Áo khoác",
          "Giày dép",
          "Túi xách",
          "Phụ kiện",
        ].indexOf(a.category) -
        [
          "Đầm",
          "Áo",
          "Quần",
          "Váy",
          "Áo khoác",
          "Giày dép",
          "Túi xách",
          "Phụ kiện",
        ].indexOf(b.category),
    ),
);
const missingMatches = computed(() =>
  props.outfit.missing.map((requested) => ({
    requested,
    itemIds: ownedMatches(requested, store.clothes).map((c) => c.id),
  })),
);
const displayMissing = computed(() =>
  missingMatches.value.filter((s) => !s.itemIds.length).map((s) => s.requested),
);
const displaySuggestions = computed(() =>
  [
    ...(props.outfit.ai?.ownedSuggestions ?? []),
    ...missingMatches.value.filter((s) => s.itemIds.length),
  ]
    .map((s) => ({
      ...s,
      itemIds: s.itemIds.filter((id) => store.clothes.some((c) => c.id === id)),
    }))
    .filter(
      (s, i, all) =>
        s.itemIds.length &&
        all.findIndex((x) => x.requested === s.requested) === i,
    ),
);
const isSaved = computed(() =>
  store.outfits.some((o) => o.id === props.outfit.id),
);
const editing = ref(false),
  removing = ref(false),
  swapping = ref(false),
  pending = ref(false),
  name = ref(""),
  notes = ref(""),
  selectedIds = ref<string[]>([]);
const replacements = computed(() =>
  items.value.map((item) => ({
    item,
    alternatives: replacementCandidates(store.clothes, props.outfit, item.id),
  })),
);
async function save() {
  pending.value = true;
  await store.saveOutfit(props.outfit);
  pending.value = false;
}
function edit() {
  name.value = props.outfit.name;
  notes.value = props.outfit.notes;
  selectedIds.value = [...props.outfit.clothingIds];
  editing.value = true;
}
function toggle(id: string) {
  selectedIds.value = selectedIds.value.includes(id)
    ? selectedIds.value.filter((i) => i !== id)
    : [...selectedIds.value, id];
}
function revised(ids: string[]): Outfit {
  const clothes = ids
    .map((id) => store.clothes.find((c) => c.id === id))
    .filter((c) => !!c);
  const evaluation = evaluateOutfit(clothes, {
    style: "",
    occasion: "",
    season: "",
  });
  const has = (category: string) =>
    clothes.some((c) => c.category === category);
  const missing = [];
  if (!has("Đầm")) {
    if (!has("Áo")) missing.push("Áo phù hợp");
    if (!has("Quần") && !has("Váy")) missing.push("Quần hoặc váy");
  }
  if (!has("Giày dép")) missing.push("Giày dép phù hợp");
  return {
    ...props.outfit,
    clothingIds: ids,
    ai: undefined,
    ...evaluation,
    reasons: evaluation.reasons.filter(
      (s) => !s.includes("Phong cách ") && !s.includes("hoàn cảnh "),
    ),
    missing,
    updatedAt: new Date().toISOString(),
  };
}
async function update() {
  if (!name.value.trim() || !selectedIds.value.length) return;
  pending.value = true;
  const result = {
    ...revised(selectedIds.value),
    name: name.value.trim(),
    notes: notes.value,
  };
  const ok = await store.saveOutfit(result);
  if (ok) {
    emit("update", result);
    editing.value = false;
  }
  pending.value = false;
}
async function swap(oldId: string, newId: string) {
  const result = revised(
    props.outfit.clothingIds.map((id) => (id === oldId ? newId : id)),
  );
  pending.value = true;
  if (isSaved.value) {
    const ok = await store.saveOutfit(result);
    if (!ok) {
      pending.value = false;
      return;
    }
  }
  emit("update", result);
  swapping.value = false;
  pending.value = false;
}
async function remove() {
  pending.value = true;
  await store.removeOutfit(props.outfit.id);
  pending.value = false;
  removing.value = false;
}
async function worn() {
  pending.value = true;
  await store.worn(props.outfit.id);
  pending.value = false;
}
</script>
<template>
  <article class="outfit-card" :class="{ 'compact-outfit': compact }">
    <div class="collage fashion-moodboard">
      <div
        v-for="item in items"
        :key="item.id"
        class="collage-piece"
        :class="{
          'new-piece': outfit.ai?.refinement?.addedItemIds.includes(item.id),
        }"
      >
        <ItemImage :item="item" contain /><span>{{ item.name }}</span>
        <small
          v-if="outfit.ai?.refinement?.addedItemIds.includes(item.id)"
          class="new-piece-label"
          >Món mới</small
        >
      </div>
      <div class="score-badge">
        {{ outfit.score }}<small>/ 100 phù hợp</small>
      </div>
    </div>
    <div class="outfit-body">
      <div class="outfit-title-row">
        <h3>{{ outfit.name }}</h3>
        <span v-if="saved" class="subtle">{{ outfit.wearCount }} lần mặc</span
        ><button
          v-else
          class="icon-button"
          :disabled="isSaved || pending"
          :aria-label="isSaved ? 'Đã lưu outfit' : 'Lưu outfit'"
          @click="save"
        >
          <Heart :size="19" :fill="isSaved ? 'currentColor' : 'none'" />
        </button>
      </div>
      <span class="pill outfit-source">{{
        outfit.ai ? "Gemini · " + outfit.ai.model : "Phối nhanh — Offline"
      }}</span>
      <p v-if="outfit.ai?.verification" class="helper">
        {{
          outfit.ai.verification === "verified"
            ? "Đã kiểm tra hình ảnh"
            : outfit.ai.verification === "text"
              ? "Phối từ hồ sơ · không gửi ảnh"
              : "Chưa kiểm tra hình ảnh · giữ bản phối từ hồ sơ"
        }}
      </p>
      <p
        v-if="
          outfit.ai?.refinement &&
          outfit.ai.refinement.responseSchemaVersion !== 2
        "
        class="helper"
      >
        Ảnh đã kiểm tra:
        {{
          outfit.ai.refinement.verifiedImageIds
            .map((id) => store.clothes.find((c) => c.id === id)?.name)
            .filter(Boolean)
            .join(", ")
        }}.
        <span
          v-if="
            outfit.clothingIds.some(
              (id) => !outfit.ai!.refinement!.verifiedImageIds.includes(id),
            )
          "
          >Một số món chỉ được đánh giá từ hồ sơ.</span
        >
      </p>
      <SmartRefinementResult
        v-if="outfit.ai?.refinement?.responseSchemaVersion === 2 && !compact"
        :result="outfit.ai.refinement"
      />
      <div
        v-if="
          outfit.ai &&
          !compact &&
          outfit.ai.refinement?.responseSchemaVersion !== 2
        "
        class="ai-look-details"
      >
        <p>{{ outfit.ai.description }}</p>
        <details>
          <summary>Phân tích stylist</summary>
          <dl>
            <dt>Màu sắc</dt>
            <dd>{{ outfit.ai.colorHarmony }}</dd>
            <dt>Tỷ lệ / phom</dt>
            <dd>{{ outfit.ai.silhouetteBalance }}</dd>
            <dt>Phong cách</dt>
            <dd>{{ outfit.ai.styleConsistency }}</dd>
            <dt>Hoàn cảnh</dt>
            <dd>{{ outfit.ai.occasionSuitability }}</dd>
          </dl>
        </details>
        <p
          v-for="warning in outfit.ai.warnings"
          :key="warning"
          class="missing-note"
        >
          {{ warning }}
        </p>
        <p class="helper">
          Điểm số là đánh giá chủ quan của AI, chưa được đo độ chính xác.
        </p>
      </div>
      <div
        v-if="!compact && outfit.ai?.refinement?.responseSchemaVersion !== 2"
        class="outfit-details"
      >
        <ul>
          <li v-for="reason in outfit.reasons" :key="reason">{{ reason }}</li>
        </ul>
        <p class="wear-tip">{{ outfit.tips }}</p>
        <p v-if="outfit.notes" class="outfit-note">{{ outfit.notes }}</p>
      </div>
      <p v-if="displayMissing.length" class="missing-note">
        Đề xuất cần kiểm tra: {{ displayMissing.join(", ") }}. Kiểm tra tủ trước
        khi mua thêm.
      </p>
      <div v-if="displaySuggestions.length" class="owned-suggestions">
        <p v-for="suggestion in displaySuggestions" :key="suggestion.requested">
          Đang sở hữu món tương đương “{{ suggestion.requested }}”:
          {{
            suggestion.itemIds
              .map((id) => store.clothes.find((c) => c.id === id)?.name)
              .filter(Boolean)
              .join(", ")
          }}. Chưa tự thêm vào outfit; cần đánh giá tổng thể.
        </p>
      </div>
      <div class="outfit-actions">
        <template v-if="saved"
          ><button class="text-button" :disabled="pending" @click="worn">
            <Check :size="16" />Đã mặc</button
          ><button class="text-button" @click="edit">
            <Pencil :size="15" />Chỉnh sửa</button
          ><button
            class="icon-button"
            aria-label="Xóa outfit"
            @click="removing = true"
          >
            <Trash2 :size="16" /></button></template
        ><template v-else
          ><button
            class="text-button"
            :disabled="pending || isSaved"
            @click="save"
          >
            <Heart :size="16" />{{ isSaved ? "Đã lưu" : "Lưu outfit" }}</button
          ><button
            v-if="!compact && !outfit.ai"
            class="text-button"
            @click="swapping = !swapping"
          >
            <Repeat2 :size="16" />Đổi món</button
          ><RouterLink v-if="compact" class="text-button" to="/style"
            >Phối thêm<Repeat2 :size="16" /></RouterLink
        ></template>
      </div>
      <div v-if="outfit.ai && !compact" class="feedback-panel">
        <div class="button-row">
          <button
            class="text-button"
            :aria-pressed="feedbackState === 'like'"
            @click="feedback('like')"
          >
            Thích bản phối</button
          ><button
            class="text-button"
            :aria-pressed="feedbackState === 'dislike'"
            @click="feedback('dislike')"
          >
            Không thích
          </button>
        </div>
        <label
          >Lý do chưa thích (tùy chọn)<input
            v-model="feedbackReason"
            maxlength="500"
            placeholder="Quá trang trọng, không hợp phom…" /></label
        ><template v-if="!saved && !hideAiSwap"
          ><label
            >Món muốn đổi bằng AI<select v-model="aiSwapItem">
              <option
                v-for="item in items"
                :key="item.id"
                :value="item.id"
                :disabled="item.id === outfit.ai?.anchorItemId"
              >
                {{ item.name }}
              </option>
            </select></label
          ><button
            class="text-button"
            :disabled="!aiSwapItem || aiSwapItem === outfit.ai?.anchorItemId"
            @click="emit('aiSwap', aiSwapItem)"
          >
            Đổi một món bằng AI và đánh giá lại
          </button></template
        >
      </div>
      <div v-if="swapping" class="swap-panel">
        <h4>Đổi một món cùng danh mục</h4>
        <div v-for="r in replacements" :key="r.item.id">
          <label
            >{{ r.item.name
            }}<select
              :disabled="!r.alternatives.length || pending"
              :value="''"
              @change="
                swap(r.item.id, ($event.target as HTMLSelectElement).value)
              "
            >
              <option value="" disabled>
                {{
                  r.alternatives.length
                    ? "Chọn món thay thế"
                    : "Chưa có món thay thế"
                }}
              </option>
              <option
                v-for="alt in r.alternatives"
                :key="alt.id"
                :value="alt.id"
              >
                {{ alt.name }}
              </option>
            </select></label
          >
        </div>
      </div>
      <div v-if="editing" class="outfit-edit">
        <div class="section-heading">
          <h4>Chỉnh sửa outfit</h4>
          <button
            class="icon-button"
            aria-label="Đóng chỉnh sửa"
            @click="editing = false"
          >
            <X :size="16" />
          </button>
        </div>
        <label>Tên outfit<input v-model="name" maxlength="120" /></label
        ><label
          >Ghi chú<textarea v-model="notes" rows="2" maxlength="10000" />
        </label>
        <fieldset>
          <legend>Các món trong outfit</legend>
          <div class="outfit-item-picker">
            <label
              v-for="item in store.clothes"
              :key="item.id"
              class="checkbox-label"
              ><input
                type="checkbox"
                :checked="selectedIds.includes(item.id)"
                @change="toggle(item.id)"
              />{{ item.name }}</label
            >
          </div>
        </fieldset>
        <button
          class="button"
          :disabled="pending || !name.trim() || !selectedIds.length"
          @click="update"
        >
          Lưu thay đổi
        </button>
      </div>
    </div>
    <ConfirmDialog
      v-if="removing"
      title="Xóa outfit đã lưu?"
      message="Các món đồ gốc vẫn có trong tủ của bạn. Chỉ bản phối này bị xóa."
      label="Xóa outfit"
      :busy="pending"
      @cancel="removing = false"
      @confirm="remove"
    />
  </article>
</template>
