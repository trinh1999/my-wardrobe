<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { X, Upload, Camera, Plus, Trash2, LoaderCircle } from "@lucide/vue";
import {
  categories,
  styles,
  seasons,
  occasions,
  patterns,
  type Clothing,
} from "../types";
import { toPlainData } from "../services/cloneable";
import { processImage } from "../services/images";
import { friendlyError } from "../services/database";
import { useWardrobe } from "../stores/wardrobe";
import { useUi } from "../stores/ui";
import AiAnalysisPanel from "./AiAnalysisPanel.vue";
import ItemImage from "./ItemImage.vue";
import ConfirmDialog from "./ConfirmDialog.vue";
const store = useWardrobe(),
  ui = useUi();
const dialog = ref<HTMLDialogElement>(),
  upload = ref<HTMLInputElement>(),
  camera = ref<HTMLInputElement>();
const drafts = ref<Clothing[]>(
  ui.editingItem ? [toPlainData(ui.editingItem)] : [],
);
const selected = ref(0),
  busy = ref(false),
  error = ref(""),
  deleting = ref(false),
  discarding = ref(false),
  dirty = ref(false);
const draft = computed(() => drafts.value[selected.value]);
onMounted(() => dialog.value?.showModal());
function close() {
  if (dirty.value) discarding.value = true;
  else ui.editorOpen = false;
}
async function importFiles(event: Event) {
  const input = event.target as HTMLInputElement,
    files = Array.from(input.files ?? []);
  input.value = "";
  if (!files.length) return;
  if (files.length > 20) {
    error.value = "Mỗi lần thêm tối đa 20 ảnh để tránh đầy bộ nhớ.";
    return;
  }
  busy.value = true;
  error.value = "";
  for (const file of files) {
    try {
      const processed = await processImage(file);
      if (ui.editingItem && draft.value) {
        // Keep provenance so the old visual profile is explicitly marked stale.
        draft.value.aiCrop = undefined;
        draft.value.image = processed.image;
        draft.value.processedImage = undefined;
        draft.value.color = processed.color;
      } else {
        const now = new Date().toISOString();
        drafts.value.push({
          id: crypto.randomUUID(),
          name: file.name.replace(/\.[^.]+$/, "").slice(0, 120),
          category: "Áo",
          subcategory: "",
          ...processed,
          secondaryColor: "",
          pattern: "Trơn",
          material: "",
          styles: ["Tối giản"],
          seasons: ["Quanh năm"],
          occasions: ["Hằng ngày"],
          formality: 1,
          notes: "",
          favorite: false,
          wearCount: 0,
          createdAt: now,
          updatedAt: now,
        });
      }
      dirty.value = true;
    } catch (e) {
      error.value = `${file.name}: ${friendlyError(e)}`;
      store.notify(error.value, true);
    }
  }
  busy.value = false;
}
function toggle(list: string[], value: string) {
  const i = list.indexOf(value);
  i >= 0 ? list.splice(i, 1) : list.push(value);
  dirty.value = true;
}
async function save() {
  if (!drafts.value.length) return;
  const invalid = drafts.value.findIndex((d) => !d.name.trim());
  if (invalid >= 0) {
    selected.value = invalid;
    error.value = "Vui lòng đặt tên cho tất cả món đồ.";
    return;
  }
  busy.value = true;
  error.value = "";
  const saved = await store.saveClothes(
    drafts.value.map((d) => ({
      ...d,
      name: d.name.trim(),
      updatedAt: new Date().toISOString(),
    })),
  );
  busy.value = false;
  if (saved) ui.editorOpen = false;
}
async function remove() {
  if (!draft.value) return;
  busy.value = true;
  const ok = await store.removeClothing(draft.value.id);
  busy.value = false;
  deleting.value = false;
  if (ok) ui.editorOpen = false;
}
</script>
<template>
  <dialog
    ref="dialog"
    class="editor-dialog"
    aria-labelledby="editor-title"
    @cancel.prevent="!busy && close()"
  >
    <div class="modal-header">
      <div>
        <span class="eyebrow">MỘT CHÚT CHĂM CHÚT CHO TỦ ĐỒ</span>
        <h2 id="editor-title">
          {{ ui.editingItem ? "Chi tiết món đồ" : "Thêm món đồ mới" }}
        </h2>
      </div>
      <button
        class="icon-button"
        aria-label="Đóng"
        :disabled="busy"
        @click="close"
      >
        <X />
      </button>
    </div>
    <form @submit.prevent="save" @input="dirty = true">
      <div class="editor-content">
        <input
          ref="upload"
          type="file"
          accept="image/*"
          :multiple="!ui.editingItem"
          hidden
          @change="importFiles"
        />
        <input
          ref="camera"
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          @change="importFiles"
        />
        <div class="editor-media">
          <div v-if="draft" class="editor-preview">
            <ItemImage :item="draft" contain />
          </div>
          <div v-else class="upload-placeholder">
            <Upload :size="40" :stroke-width="1" />
            <h3>Bắt đầu từ một bức ảnh</h3>
            <p>Ảnh rõ nét, nền đơn giản sẽ giúp tủ đồ của bạn đẹp hơn.</p>
          </div>
          <div class="button-row">
            <button
              type="button"
              class="button secondary"
              :disabled="busy"
              @click="upload?.click()"
            >
              <Upload :size="17" />{{ draft ? "Chọn ảnh" : "Thư viện" }}</button
            ><button
              type="button"
              class="button secondary"
              :disabled="busy"
              @click="camera?.click()"
            >
              <Camera :size="17" />Chụp ảnh
            </button>
          </div>
          <p class="helper">
            Tối đa 20 MB/ảnh · Tự động nén còn tối đa 1200px. Ảnh lưu trên thiết
            bị; chỉ gửi ảnh nhỏ tới Google khi bạn bật và sử dụng AI.
          </p>
          <AiAnalysisPanel
            :items="drafts"
            :selected="selected"
            :existing="!!ui.editingItem"
            @dirty="dirty = true"
            @busy="busy = $event"
          />
          <div v-if="drafts.length > 1" class="draft-strip">
            <button
              v-for="(item, i) in drafts"
              :key="item.id"
              type="button"
              :class="{ active: i === selected }"
              :aria-label="`Sửa ảnh ${i + 1}`"
              @click="selected = i"
            >
              <ItemImage :item="item" />
            </button>
          </div>
          <button
            v-if="draft && !ui.editingItem"
            class="text-button"
            type="button"
            :disabled="busy"
            @click="upload?.click()"
          >
            <Plus :size="16" />Thêm ảnh khác
          </button>
        </div>
        <div v-if="draft" class="form-fields">
          <fieldset v-if="draft.ai" class="ai-visual-fields">
            <legend>Mô tả thị giác AI · có thể chỉnh sửa</legend>
            <label
              v-for="field in [
                'cut',
                'fit',
                'length',
                'neckline',
                'sleeves',
                'undertone',
                'texture',
                'layeringRole',
                'visualWeight',
                'description',
              ] as const"
              :key="field"
              >{{
                {
                  cut: "Kiểu dáng",
                  fit: "Form dáng",
                  length: "Độ dài",
                  neckline: "Kiểu cổ",
                  sleeves: "Kiểu tay áo",
                  undertone: "Undertone",
                  texture: "Texture",
                  layeringRole: "Vai trò layering",
                  visualWeight: "Độ nặng thị giác",
                  description: "Mô tả thời trang",
                }[field]
              }}<input v-model="draft.ai.data[field]" maxlength="1500"
            /></label>
            <label
              >Đặc điểm nổi bật (mỗi dòng một ý)<textarea
                :value="draft.ai.data.highlights.join('\n')"
                rows="3"
                maxlength="1500"
                @input="
                  draft.ai.data.highlights = (
                    $event.target as HTMLTextAreaElement
                  ).value
                    .split('\n')
                    .filter(Boolean)
                    .slice(0, 12)
                "
              />
            </label>
          </fieldset>
          <label
            >Tên món đồ <span class="required">*</span
            ><input
              v-model="draft.name"
              maxlength="120"
              required
              placeholder="Ví dụ: Áo sơ mi linen trắng"
          /></label>
          <div class="form-row">
            <label
              >Danh mục<select v-model="draft.category">
                <option v-for="c in categories" :key="c">{{ c }}</option>
              </select></label
            ><label
              >Danh mục con<input
                v-model="draft.subcategory"
                maxlength="100"
                placeholder="Sơ mi, áo thun…"
            /></label>
          </div>
          <div class="form-row">
            <label
              >Màu chủ đạo
              <div class="color-field">
                <input
                  v-model="draft.color"
                  type="color"
                  aria-label="Màu chủ đạo"
                /><span>{{ draft.color }}</span>
              </div></label
            ><label
              >Màu phụ (tùy chọn)
              <div class="color-field">
                <input
                  :value="draft.secondaryColor || '#d8c8b8'"
                  type="color"
                  aria-label="Màu phụ"
                  @input="
                    draft.secondaryColor = (
                      $event.target as HTMLInputElement
                    ).value
                  "
                /><button
                  v-if="draft.secondaryColor"
                  type="button"
                  class="text-button"
                  @click="draft.secondaryColor = ''"
                >
                  Bỏ màu</button
                ><span v-else>Chưa chọn</span>
              </div></label
            >
          </div>
          <p class="helper">
            Màu được phân tích từ ảnh. Chạm để chỉnh lại nếu cần.
          </p>
          <div class="form-row">
            <label
              >Họa tiết<select v-model="draft.pattern">
                <option v-for="p in patterns" :key="p">{{ p }}</option>
              </select></label
            ><label
              >Chất liệu<input
                v-model="draft.material"
                maxlength="100"
                placeholder="Cotton, linen…"
            /></label>
          </div>
          <fieldset>
            <legend>Phong cách</legend>
            <div class="chips">
              <button
                v-for="s in styles"
                :key="s"
                class="chip"
                :class="{ active: draft.styles.includes(s) }"
                type="button"
                :aria-pressed="draft.styles.includes(s)"
                @click="toggle(draft.styles, s)"
              >
                {{ s }}
              </button>
            </div>
          </fieldset>
          <fieldset>
            <legend>Mùa phù hợp</legend>
            <div class="chips">
              <button
                v-for="s in seasons"
                :key="s"
                class="chip"
                :class="{ active: draft.seasons.includes(s) }"
                type="button"
                :aria-pressed="draft.seasons.includes(s)"
                @click="toggle(draft.seasons, s)"
              >
                {{ s }}
              </button>
            </div>
          </fieldset>
          <fieldset>
            <legend>Hoàn cảnh</legend>
            <div class="chips">
              <button
                v-for="s in occasions"
                :key="s"
                class="chip"
                :class="{ active: draft.occasions.includes(s) }"
                type="button"
                :aria-pressed="draft.occasions.includes(s)"
                @click="toggle(draft.occasions, s)"
              >
                {{ s }}
              </button>
            </div>
          </fieldset>
          <label
            >Độ trang trọng<select v-model.number="draft.formality">
              <option :value="1">Thoải mái</option>
              <option :value="2">Lịch sự</option>
              <option :value="3">Trang trọng</option>
            </select></label
          >
          <label
            >Ghi chú<textarea
              v-model="draft.notes"
              maxlength="10000"
              rows="3"
              placeholder="Điều bạn muốn nhớ về món đồ này…"
            />
          </label>
          <p v-if="ui.editingItem" class="helper">
            Đã mặc {{ draft.wearCount }} lần · Thêm ngày
            {{ new Date(draft.createdAt).toLocaleDateString("vi-VN") }}
          </p>
        </div>
      </div>
      <p v-if="error" class="inline-error" role="alert">{{ error }}</p>
      <div class="modal-footer">
        <button
          v-if="ui.editingItem"
          type="button"
          class="text-button destructive"
          :disabled="busy"
          @click="deleting = true"
        >
          <Trash2 :size="17" />Xóa món đồ</button
        ><span v-else class="helper">{{ drafts.length }} món đồ đã chọn</span
        ><button class="button" :disabled="busy || !drafts.length">
          <LoaderCircle v-if="busy" class="spin" :size="18" />{{
            busy
              ? "Đang xử lý…"
              : `Lưu ${ui.editingItem ? "thay đổi" : "vào tủ đồ"}`
          }}
        </button>
      </div>
    </form>
    <ConfirmDialog
      v-if="deleting"
      title="Xóa món đồ này?"
      message="Món đồ và ảnh sẽ bị xóa khỏi thiết bị và các outfit đã lưu. Hãy sao lưu nếu bạn muốn giữ lại."
      label="Xóa món đồ"
      :busy="busy"
      @cancel="deleting = false"
      @confirm="remove"
    />
    <ConfirmDialog
      v-if="discarding"
      title="Bỏ thay đổi chưa lưu?"
      message="Ảnh và thông tin bạn vừa nhập chưa được lưu vào tủ đồ."
      label="Bỏ thay đổi"
      @cancel="discarding = false"
      @confirm="ui.editorOpen = false"
    />
  </dialog>
</template>
