<script setup lang="ts">
import { computed, ref } from "vue";
import { Heart, Check, Repeat2, Pencil, Trash2, X } from "@lucide/vue";
import type { Outfit } from "../types";
import { useWardrobe } from "../stores/wardrobe";
import {
  replacementCandidates,
  evaluateOutfit,
} from "../services/recommendation";
import ItemImage from "./ItemImage.vue";
import ConfirmDialog from "./ConfirmDialog.vue";
const props = defineProps<{
  outfit: Outfit;
  compact?: boolean;
  saved?: boolean;
}>();
const emit = defineEmits<{ update: [outfit: Outfit] }>();
const store = useWardrobe();
const items = computed(() =>
  props.outfit.clothingIds
    .map((id) => store.clothes.find((i) => i.id === id))
    .filter((i) => !!i),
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
    <div class="collage">
      <div v-for="item in items" :key="item.id" class="collage-piece">
        <ItemImage :item="item" contain /><span>{{ item.name }}</span>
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
      <div v-if="!compact" class="outfit-details">
        <ul>
          <li v-for="reason in outfit.reasons" :key="reason">{{ reason }}</li>
        </ul>
        <p class="wear-tip">{{ outfit.tips }}</p>
        <p v-if="outfit.notes" class="outfit-note">{{ outfit.notes }}</p>
      </div>
      <p v-if="outfit.missing.length" class="missing-note">
        Gợi ý bổ sung: {{ outfit.missing.join(", ") }}. Các món này chưa có
        trong tủ.
      </p>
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
            v-if="!compact"
            class="text-button"
            @click="swapping = !swapping"
          >
            <Repeat2 :size="16" />Đổi món</button
          ><RouterLink v-if="compact" class="text-button" to="/style"
            >Phối thêm<Repeat2 :size="16" /></RouterLink
        ></template>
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
