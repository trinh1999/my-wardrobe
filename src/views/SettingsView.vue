<script setup lang="ts">
import { onMounted, ref, shallowRef } from "vue";
import {
  Download,
  Upload,
  Database,
  ShieldCheck,
  Smartphone,
  Trash2,
  HardDrive,
  Check,
  Info,
} from "@lucide/vue";
import { db, friendlyError } from "../services/database";
import {
  exportBackup,
  readBackup,
  restoreBackup,
  downloadBlob,
  type BackupData,
} from "../services/backup";
import { useWardrobe } from "../stores/wardrobe";
import WardrobeAnalysisPanel from "../components/WardrobeAnalysisPanel.vue";
import AiSettings from "../components/AiSettings.vue";
import PreferencesPanel from "../components/PreferencesPanel.vue";
import ConfirmDialog from "../components/ConfirmDialog.vue";
const store = useWardrobe(),
  input = ref<HTMLInputElement>(),
  busy = ref(false),
  // A backup is an immutable preview, not an editable reactive form.
  pending = shallowRef<BackupData | null>(null),
  mode = ref<"merge" | "replace">("merge"),
  confirm = ref<"restore" | "clear" | "">(""),
  usage = ref(0),
  quota = ref(0),
  persistent = ref(false),
  persistSupported = ref(false),
  error = ref("");
function bytes(value: number) {
  return value < 1024 * 1024
    ? `${(value / 1024).toFixed(0)} KB`
    : `${(value / 1024 / 1024).toFixed(1)} MB`;
}
async function estimate() {
  try {
    const storage = navigator.storage;
    const estimate = await storage?.estimate?.();
    usage.value = estimate?.usage ?? 0;
    quota.value = estimate?.quota ?? 0;
    persistent.value = (await storage?.persisted?.()) ?? false;
    persistSupported.value = !!storage?.persist;
  } catch {
    /* Browser may not expose storage estimates. */
  }
}
onMounted(estimate);
async function persist() {
  try {
    persistent.value = await navigator.storage.persist();
    store.notify(
      persistent.value
        ? "Đã bật lưu trữ bền vững trên trình duyệt này."
        : "Trình duyệt chưa cấp quyền. Hãy cài ứng dụng và sao lưu định kỳ.",
    );
  } catch (e) {
    store.notify(friendlyError(e), true);
  }
}
async function backup() {
  busy.value = true;
  error.value = "";
  try {
    const blob = await exportBackup();
    downloadBlob(
      blob,
      `my-wardrobe-${new Date().toISOString().slice(0, 10)}.zip`,
    );
    await db.settings.put({
      key: "lastBackup",
      value: new Date().toISOString(),
    });
    store.notify("Đã tạo file backup. Hãy giữ file ZIP ở nơi an toàn.");
    await estimate();
  } catch (e) {
    error.value = friendlyError(e);
    store.notify(error.value, true);
  } finally {
    busy.value = false;
  }
}
async function importFile(event: Event) {
  const field = event.target as HTMLInputElement,
    file = field.files?.[0];
  field.value = "";
  if (!file) return;
  busy.value = true;
  pending.value = null;
  error.value = "";
  try {
    pending.value = await readBackup(file);
  } catch (e) {
    error.value = friendlyError(e);
    store.notify(error.value, true);
  } finally {
    busy.value = false;
  }
}
async function restore() {
  if (!pending.value) return;
  busy.value = true;
  error.value = "";
  try {
    await restoreBackup(pending.value, mode.value);
    await store.refresh();
    pending.value = null;
    store.notify("Đã khôi phục dữ liệu thành công.");
    await estimate();
  } catch (e) {
    error.value = friendlyError(e);
    store.notify(error.value, true);
  } finally {
    busy.value = false;
    confirm.value = "";
  }
}
async function clear() {
  busy.value = true;
  try {
    await db.transaction("rw", db.tables, async () => {
      for (const table of db.tables) await table.clear();
    });
    await store.refresh();
    await estimate();
    store.notify("Đã xóa dữ liệu trên thiết bị này.");
  } catch (e) {
    error.value = friendlyError(e);
    store.notify(error.value, true);
  } finally {
    busy.value = false;
    confirm.value = "";
  }
}
</script>
<template>
  <section class="page-intro">
    <div>
      <span class="eyebrow">KHÔNG GIAN RIÊNG, THEO CÁCH CỦA BẠN</span>
      <h1>Chăm chút <em>tủ đồ.</em></h1>
      <p>Dữ liệu của bạn luôn thuộc về bạn.</p>
    </div>
  </section>
  <div class="settings-grid">
    <AiSettings />
    <WardrobeAnalysisPanel /><PreferencesPanel />
    <section class="settings-card">
      <div class="settings-heading">
        <span class="round-icon"><Database :size="22" /></span>
        <div>
          <h2>Sao lưu & khôi phục</h2>
          <p>Giữ những món đồ yêu thích thật an toàn.</p>
        </div>
      </div>
      <p>
        Xuất toàn bộ thông tin, ảnh và lịch sử mặc thành một file ZIP. Sao lưu
        định kỳ trước khi đổi thiết bị hoặc xóa dữ liệu trình duyệt.
      </p>
      <div class="button-row">
        <button class="button" :disabled="busy" @click="backup">
          <Download :size="17" />Xuất backup ZIP</button
        ><button
          class="button secondary"
          :disabled="busy"
          @click="input?.click()"
        >
          <Upload :size="17" />Nhập backup</button
        ><input
          ref="input"
          hidden
          type="file"
          accept=".zip,application/zip"
          @change="importFile"
        />
      </div>
      <p v-if="busy" class="helper" role="status">
        Đang xử lý dữ liệu, vui lòng đợi…
      </p>
      <p v-if="error" class="inline-error" role="alert">{{ error }}</p>
      <div v-if="pending" class="restore-preview">
        <h3>Backup hợp lệ, sẵn sàng khôi phục</h3>
        <p>
          {{ pending.clothes.length }} món đồ ·
          {{ pending.outfits.length }} outfit ·
          {{ pending.wearHistory.length }} lần mặc
        </p>
        <label
          >Cách khôi phục<select v-model="mode">
            <option value="merge">Gộp vào tủ đồ hiện tại</option>
            <option value="replace">Thay thế toàn bộ dữ liệu</option>
          </select></label
        >
        <p class="helper">
          {{
            mode === "merge"
              ? "Giữ nguyên dữ liệu hiện có khi trùng ID. Chỉ thêm dữ liệu mới từ backup."
              : "Dữ liệu hiện tại sẽ bị xóa và thay bằng nội dung file backup."
          }}
        </p>
        <div class="button-row">
          <button
            class="button"
            :disabled="busy"
            @click="mode === 'replace' ? (confirm = 'restore') : restore()"
          >
            Khôi phục dữ liệu</button
          ><button class="text-button" :disabled="busy" @click="pending = null">
            Hủy
          </button>
        </div>
      </div>
    </section>
    <section class="settings-card">
      <div class="settings-heading">
        <span class="round-icon"><HardDrive :size="22" /></span>
        <div>
          <h2>Bộ nhớ thiết bị</h2>
          <p>Lưu trữ cục bộ, không tốn phí hàng tháng.</p>
        </div>
      </div>
      <div class="storage-amount">
        {{ bytes(usage)
        }}<small>{{
          quota
            ? " / " + bytes(quota) + " khả dụng theo trình duyệt"
            : " · ước tính chưa khả dụng"
        }}</small>
      </div>
      <div class="storage-track">
        <div
          :style="{
            width: quota
              ? `${Math.max(1, Math.min(100, (usage / quota) * 100))}%`
              : '0%',
          }"
        />
      </div>
      <p class="helper">
        Ước tính gồm dữ liệu ứng dụng và cache trên cùng origin.
      </p>
      <div class="storage-status">
        <ShieldCheck :size="18" /><span>{{
          persistent
            ? "Lưu trữ bền vững đã được cấp"
            : "Trình duyệt có thể thu hồi dữ liệu khi thiếu bộ nhớ"
        }}</span>
      </div>
      <button
        v-if="persistSupported && !persistent"
        class="text-button"
        @click="persist"
      >
        Yêu cầu lưu trữ bền vững<Check :size="16" />
      </button>
    </section>
    <section class="settings-card">
      <div class="settings-heading">
        <span class="round-icon"><Smartphone :size="22" /></span>
        <div>
          <h2>Mang tủ đồ theo bạn</h2>
          <p>Cài ứng dụng trên màn hình chính.</p>
        </div>
      </div>
      <div class="install-instructions">
        <h3>Trên Android</h3>
        <p>
          Mở bằng Chrome → menu ⋮ → “Thêm vào màn hình chính” hoặc “Cài đặt ứng
          dụng”.
        </p>
        <h3>Trên iPhone</h3>
        <p>Mở bằng Safari → Chia sẻ → “Thêm vào MH chính” → Thêm.</p>
      </div>
      <p class="helper">
        Cần mở bản production qua HTTPS (hoặc localhost). Sau lần tải đầu, chờ
        thông báo sẵn sàng offline trước khi ngắt mạng.
      </p>
    </section>
    <section class="settings-card privacy-card">
      <ShieldCheck :size="32" :stroke-width="1.2" />
      <h2>Riêng tư từ thiết kế.</h2>
      <p>
        Ảnh và tủ đồ được lưu trong IndexedDB trên trình duyệt này. Chế độ
        offline không gửi ảnh ra ngoài; AI chỉ gửi ảnh nhỏ và metadata sau khi
        bạn đồng ý và nhấn nút AI.
      </p>
      <p>
        Ứng dụng không tự đồng bộ giữa thiết bị. Chuyển tủ đồ bằng file backup
        ZIP.
      </p>
      <div class="privacy-note">
        <Info :size="16" />Nhận diện quần áo AI là tùy chọn, cần cấu hình trong
        phiên. Xóa nền AI chưa tích hợp; bạn có thể nhập thủ công.
      </div>
    </section>
    <section class="settings-card danger-zone">
      <div>
        <h2>Xóa toàn bộ dữ liệu</h2>
        <p>Xóa tủ đồ, outfit, lịch sử và cài đặt trên trình duyệt này.</p>
      </div>
      <button
        class="button danger-outline"
        :disabled="busy"
        @click="confirm = 'clear'"
      >
        <Trash2 :size="17" />Xóa dữ liệu
      </button>
    </section>
  </div>
  <p class="version-label">
    MY WARDROBE · PHIÊN BẢN 1.0.0 · MADE FOR YOUR EVERYDAY
  </p>
  <ConfirmDialog
    v-if="confirm"
    :title="
      confirm === 'clear' ? 'Xóa toàn bộ tủ đồ?' : 'Thay thế dữ liệu hiện tại?'
    "
    :message="
      confirm === 'clear'
        ? 'Thao tác này không thể hoàn tác. Toàn bộ ảnh, món đồ và outfit sẽ bị xóa. Hãy xuất backup trước khi tiếp tục.'
        : 'Toàn bộ dữ liệu hiện tại sẽ bị thay bằng file backup đã chọn. Thao tác này không thể hoàn tác nếu bạn chưa sao lưu.'
    "
    :label="confirm === 'clear' ? 'Xóa toàn bộ' : 'Thay thế dữ liệu'"
    :busy="busy"
    @cancel="confirm = ''"
    @confirm="confirm === 'clear' ? clear() : restore()"
  />
</template>
