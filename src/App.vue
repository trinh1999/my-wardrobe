<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from "vue";
import { useRoute } from "vue-router";
import {
  Home,
  Shirt,
  Sparkles,
  Heart,
  Settings2,
  Plus,
  ArrowUpRight,
  ShieldCheck,
  WifiOff,
  CheckCircle2,
  AlertCircle,
  X,
  Download,
} from "@lucide/vue";
import { registerSW } from "virtual:pwa-register";
import { useWardrobe } from "./stores/wardrobe";
import { useUi } from "./stores/ui";
import ClothingEditor from "./components/ClothingEditor.vue";
const store = useWardrobe(),
  ui = useUi(),
  route = useRoute();
const offline = ref(!navigator.onLine),
  updateAvailable = ref(false);
const nav = [
  { to: "/", label: "Trang chủ", icon: Home },
  { to: "/wardrobe", label: "Tủ đồ", icon: Shirt },
  { to: "/style", label: "Phối đồ", icon: Sparkles },
  { to: "/favorites", label: "Yêu thích", icon: Heart },
  { to: "/settings", label: "Cài đặt", icon: Settings2 },
];
const updateSW = registerSW({
  onNeedRefresh: () => (updateAvailable.value = true),
  onOfflineReady: () => store.notify("Tủ đồ đã sẵn sàng sử dụng offline."),
  onRegisterError: () =>
    store.notify(
      "Chưa bật được chế độ offline. Hãy thử tải lại khi có mạng.",
      true,
    ),
});
function focusContent() {
  document.getElementById("main-content")?.focus();
}
function onlineChanged() {
  offline.value = !navigator.onLine;
}
onMounted(() => {
  store.refresh().catch(() => {});
  window.addEventListener("online", onlineChanged);
  window.addEventListener("offline", onlineChanged);
});
onBeforeUnmount(() => {
  window.removeEventListener("online", onlineChanged);
  window.removeEventListener("offline", onlineChanged);
});
</script>
<template>
  <div class="app-shell">
    <a class="skip-link" href="#main-content" @click.prevent="focusContent"
      >Đến nội dung chính</a
    >
    <aside class="sidebar">
      <RouterLink to="/" class="brand" aria-label="My Wardrobe — Trang chủ"
        ><svg viewBox="0 0 40 40" fill="none" aria-hidden="true">
          <path
            d="M18 13c-3-5 6-8 6-3 0 3-4 3-4 6v3L7 27c-2 1-1 4 1 4h24c2 0 3-3 1-4l-13-8"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
          /></svg
        ><span>my wardrobe<small>LESS, BUT BETTER.</small></span></RouterLink
      >
      <div class="sidebar-label">TỦ ĐỒ CỦA BẠN</div>
      <nav class="desktop-nav" aria-label="Điều hướng chính">
        <RouterLink
          v-for="item in nav"
          :key="item.to"
          :to="item.to"
          :class="{ active: route.path === item.to }"
          ><component :is="item.icon" :size="20" :stroke-width="1.6" /><span>{{
            item.label
          }}</span
          ><span
            v-if="item.to === '/wardrobe' && store.clothes.length"
            class="nav-count"
            >{{ store.clothes.length }}</span
          ></RouterLink
        >
      </nav>
      <div class="sidebar-bottom">
        <div class="sidebar-note">
          <span class="tiny-line" />
          <h3>Phong cách riêng.<br />Từ những điều sẵn có.</h3>
          <p>Tủ đồ nhỏ, cảm hứng lớn.</p>
          <RouterLink to="/style" aria-label="Khám phá phối đồ"
            ><ArrowUpRight :size="22"
          /></RouterLink>
        </div>
        <div class="local-badge">
          <ShieldCheck :size="15" />Riêng tư trên thiết bị
        </div>
      </div>
    </aside>
    <div class="workspace">
      <header class="topbar">
        <div class="breadcrumb">
          <span>Không gian cá nhân</span><span>/</span
          ><strong>{{ route.meta.title }}</strong>
        </div>
        <RouterLink to="/" class="mobile-brand"
          >my wardrobe<span>®</span></RouterLink
        >
        <div class="topbar-actions">
          <span class="connection"
            ><span v-if="!offline" class="status-dot" /><WifiOff
              v-else
              :size="14"
            />{{ offline ? "Đang offline" : "Lưu trên thiết bị" }}</span
          ><button
            class="add-top icon-button"
            aria-label="Thêm quần áo"
            @click="ui.openEditor()"
          >
            <Plus :size="20" />
          </button>
          <div class="avatar" aria-label="Tủ đồ cá nhân">M</div>
        </div>
      </header>
      <main id="main-content" tabindex="-1">
        <div v-if="updateAvailable" class="update-banner" role="status">
          <Download :size="18" /><span>Phiên bản mới đã sẵn sàng.</span
          ><button
            class="text-button"
            :disabled="ui.editorOpen"
            @click="updateSW(true)"
          >
            Cập nhật</button
          ><button
            class="icon-button"
            aria-label="Để sau"
            @click="updateAvailable = false"
          >
            <X :size="16" />
          </button>
        </div>
        <div v-if="store.error" class="error-banner" role="alert">
          <AlertCircle :size="22" />
          <p>{{ store.error }}</p>
          <button
            class="button secondary"
            @click="store.refresh().catch(() => {})"
          >
            Thử lại
          </button>
        </div>
        <div v-else-if="store.loading" class="loading-state" role="status">
          <div class="loading-ring" />
          <p>Đang mở tủ đồ của bạn…</p>
        </div>
        <RouterView v-else />
      </main>
    </div>
    <nav class="bottom-nav" aria-label="Điều hướng di động">
      <RouterLink
        v-for="item in nav"
        :key="item.to"
        :to="item.to"
        :class="{ active: route.path === item.to }"
        ><component :is="item.icon" :size="21" :stroke-width="1.6" /><span>{{
          item.label
        }}</span></RouterLink
      >
    </nav>
    <ClothingEditor v-if="ui.editorOpen" /><Transition name="toast"
      ><div
        v-if="store.toast"
        class="toast-message"
        :class="{ 'toast-error': store.toastError }"
        role="status"
      >
        <AlertCircle v-if="store.toastError" :size="20" /><CheckCircle2
          v-else
          :size="20"
        /><span>{{ store.toast }}</span
        ><button aria-label="Đóng thông báo" @click="store.toast = ''">
          <X :size="16" />
        </button></div
    ></Transition>
  </div>
</template>
