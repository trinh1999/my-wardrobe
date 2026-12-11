<script setup lang="ts">
import { computed } from "vue";
import { Shirt, Layers, Footprints, Sparkles } from "@lucide/vue";
import type { RefinementResponse, StylingAction } from "../services/ai/types";
import { refinementGoals } from "../services/ai/refinementGoals";
import { useWardrobe } from "../stores/wardrobe";
import ItemImage from "./ItemImage.vue";
const props = defineProps<{ result: RefinementResponse }>();
const store = useWardrobe();
const goalTitle = computed(
  () =>
    refinementGoals.find((g) => g.id === props.result.refinementGoal)?.title ??
    "Hoàn thiện outfit",
);
const names = (ids: string[]) =>
  ids
    .map((id) => store.clothes.find((c) => c.id === id)?.name ?? "Món đã xóa")
    .join(", ");
const item = (id: string) => store.clothes.find((c) => c.id === id);
const groups = computed(() => {
  const rows = [...(props.result.stylingActions ?? [])].sort(
    (a, b) => a.priority - b.priority,
  );
  const groups: { key: string; actions: StylingAction[] }[] = [];
  rows.forEach((action, i) => {
    const key = action.alternativeGroup ?? `step-${i}`;
    const existing = groups.find((g) => g.key === key);
    if (existing) existing.actions.push(action);
    else groups.push({ key, actions: [action] });
  });
  return groups;
});
const unverified = computed(() =>
  props.result.refinedItemIds.filter(
    (id) => !props.result.verifiedImageIds.includes(id),
  ),
);
const icon = (type: string) =>
  type === "layering" || type.startsWith("jacket")
    ? Layers
    : type === "footwear_styling" || type === "cuff_roll"
      ? Footprints
      : type.includes("tuck") || type === "sleeve_roll"
        ? Shirt
        : Sparkles;
</script>
<template>
  <div class="smart-refinement refinement-comparison">
    <span class="pill refinement-goal-label">{{ goalTitle }}</span>
    <p class="refinement-summary">{{ result.summary }}</p>
    <p
      v-if="
        !result.addedItemIds.length &&
        !result.removedItemIds.length &&
        result.refinementGoal !== 'keep'
      "
      class="helper keep-outfit"
    >
      Giữ nguyên trang phục
    </p>
    <div v-else class="refinement-changes">
      <p v-if="result.addedItemIds.length">
        <strong>Bổ sung:</strong> {{ names(result.addedItemIds) }}
      </p>
      <p v-if="result.removedItemIds.length">
        <strong>Bỏ / thay:</strong> {{ names(result.removedItemIds) }}
      </p>
      <p v-for="pair in result.replacements" :key="pair.fromId">
        {{ names([pair.fromId]) }} → {{ names([pair.toId]) }}: {{ pair.reason }}
      </p>
      <p v-for="reason in result.changeReasons" :key="reason">{{ reason }}</p>
    </div>
    <div v-if="groups.length" class="styling-steps">
      <h4>Cách mặc từng bước</h4>
      <ol>
        <li v-for="group in groups" :key="group.key">
          <p v-if="group.actions.length > 1" class="helper">
            Chọn một cách phù hợp trong nhóm này
          </p>
          <div
            v-for="action in group.actions"
            :key="action.title"
            class="styling-action"
          >
            <div class="styling-action-heading">
              <component :is="icon(action.type)" :size="18" /><strong>{{
                action.title
              }}</strong>
            </div>
            <p>{{ action.instruction }}</p>
            <p class="helper">{{ action.reason }}</p>
            <div class="styling-action-items">
              <template v-for="id in action.itemIds" :key="id"
                ><ItemImage v-if="item(id)" :item="item(id)!" contain
              /></template>
            </div>
            <p v-if="action.condition" class="action-condition">
              Điều kiện: {{ action.condition }}
            </p>
          </div>
        </li>
      </ol>
    </div>
    <div v-if="result.optionalAccessories?.length" class="optional-accessories">
      <h4>Phụ kiện tùy chọn · chưa thêm</h4>
      <div
        v-for="suggestion in result.optionalAccessories"
        :key="suggestion.itemId"
        class="optional-piece"
      >
        <ItemImage
          v-if="item(suggestion.itemId)"
          :item="item(suggestion.itemId)!"
          contain
        />
        <p>{{ names([suggestion.itemId]) }} — {{ suggestion.reason }}</p>
      </div>
    </div>
    <div
      v-if="result.alternativeSuggestions?.length"
      class="alternative-suggestions"
    >
      <h4>Phương án khác · chưa áp dụng</h4>
      <p
        v-for="suggestion in result.alternativeSuggestions"
        :key="JSON.stringify([suggestion.itemId, suggestion.replacesItemId])"
      >
        {{ names([suggestion.itemId])
        }}<span v-if="suggestion.replacesItemId">
          thay cho {{ names([suggestion.replacesItemId]) }}</span
        >: {{ suggestion.reason }}
      </p>
    </div>
    <p v-if="result.unavailableAccessories?.length" class="helper">
      Chưa tìm thấy phụ kiện phù hợp trong hồ sơ đã xét:
      {{ result.unavailableAccessories.join(", ") }}. Hãy kiểm tra tủ trước khi
      mua thêm.
    </p>
    <details>
      <summary>Phân tích chi tiết và phạm vi hình ảnh</summary>
      <p>{{ result.visualAssessment.colorHarmony }}</p>
      <p>{{ result.visualAssessment.silhouetteBalance }}</p>
      <p>{{ result.visualAssessment.textureLayering }}</p>
      <p>{{ result.visualAssessment.occasionSuitability }}</p>
      <p v-if="result.visualFocus?.length">
        Điểm nhấn: {{ result.visualFocus.join("; ") }}
      </p>
      <p><strong>Giữ nguyên:</strong> {{ names(result.keptItemIds) }}</p>
      <p>
        <strong>Đã kiểm tra ảnh:</strong> {{ names(result.verifiedImageIds) }}
      </p>
      <p v-if="unverified.length">
        <strong>Chỉ đánh giá từ hồ sơ:</strong> {{ names(unverified) }}.
      </p>
      <p v-for="warning in result.warnings" :key="warning" class="missing-note">
        {{ warning }}
      </p>
      <p class="helper">
        Điểm số là tham khảo; hình minh họa không xác nhận độ vừa, kích thước
        hoặc chất liệu thực tế.
      </p>
    </details>
  </div>
</template>
