<script setup lang="ts">
import { ref, onBeforeUnmount, computed } from "vue";
import { AI_MODELS } from "../services/ai/types";
import {
  aiTextTimeoutMs,
  aiImageTimeoutMs,
  aiEnabled,
  aiModel,
  configureAi,
  clearAiSession,
} from "../services/ai/session";
const mode = ref("proxy"),
  key = ref(""),
  url = ref(""),
  token = ref(""),
  consent = ref(false),
  error = ref("");
const loginUrl = computed(() => {
  try {
    const parsed = new URL(url.value);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password
      ? `${parsed.origin}/login`
      : "";
  } catch {
    return "";
  }
});
function clearInputs() {
  key.value = "";
  token.value = "";
}
onBeforeUnmount(clearInputs);
function enable() {
  error.value = "";
  try {
    configureAi(
      aiModel.value,
      mode.value === "proxy"
        ? { proxyUrl: url.value.trim(), accessToken: token.value.trim() }
        : { key: key.value.trim() },
      consent.value,
    );
    clearInputs();
  } catch (e) {
    error.value = e instanceof Error ? e.message : "Không bật được AI.";
  }
}
</script>
<template>
  <section class="settings-card ai-settings">
    <h2>AI Stylist · Gemini</h2>
    <p>
      AI mặc định tắt. Khi bạn nhấn phân tích/phối đồ, ảnh đã thu nhỏ và
      metadata được gửi tới Google (qua proxy nếu chọn). Free Tier có thể dùng
      nội dung để cải thiện sản phẩm theo điều khoản Google. Hạn mức thay đổi
      theo project; không tự bật billing.
    </p>
    <p class="helper">
      Chỉ dùng ảnh riêng của món đồ. Hãy cắt bỏ người và nền riêng tư trước khi
      gửi; ứng dụng chưa xóa nền tự động.
    </p>
    <div v-if="aiEnabled" class="ai-session-active">
      <p role="status">AI đang bật trong phiên · {{ aiModel }}</p>
      <button
        class="button secondary"
        @click="
          clearAiSession();
          consent = false;
          clearInputs();
        "
      >
        Tắt AI và quên thông tin phiên
      </button>
    </div>
    <form v-else class="form-fields" @submit.prevent="enable">
      <label
        >Kết nối AI<select v-model="mode">
          <option value="proxy">
            Proxy serverless có đăng nhập (khuyến nghị)
          </option>
          <option value="byok">BYOK thử nghiệm · key cá nhân</option>
        </select></label
      ><label
        >Model Gemini<select v-model="aiModel">
          <option v-for="model in AI_MODELS" :key="model">{{ model }}</option>
        </select></label
      ><template v-if="mode === 'proxy'"
        ><label
          >URL proxy HTTPS<input
            v-model="url"
            placeholder="https://stylist.example.com/v1/ai"
            type="url"
            required /></label
        ><label
          >Token đăng nhập người dùng<input
            v-model="token"
            type="password"
            autocomplete="off"
            required
        /></label>
        <p class="helper">
          <a
            v-if="loginUrl"
            :href="loginUrl"
            target="_blank"
            rel="noopener noreferrer"
            >Đăng nhập proxy</a
          >
          qua Cloudflare Access rồi nhập JWT ứng dụng. Không nhập Gemini key ở
          chế độ proxy. Token chỉ ở bộ nhớ phiên.
        </p></template
      ><template v-else
        ><p class="inline-error">
          BYOK chỉ để thử nghiệm cá nhân. Key phía client không thể bảo mật
          tuyệt đối: JavaScript hoặc extension có quyền có thể đọc key. Chỉ giữ
          trong bộ nhớ phiên; không lưu vào ZIP, IndexedDB hay localStorage.
        </p>
        <label
          >Gemini API key cá nhân<input
            v-model="key"
            type="password"
            autocomplete="off"
            required /></label></template
      ><label class="checkbox-label"
        ><input v-model="consent" type="checkbox" />Tôi đồng ý gửi ảnh món đồ và
        metadata tới Google khi chủ động dùng AI, đã đọc lưu ý Free Tier.</label
      >
      <p v-if="error" role="alert" class="inline-error">{{ error }}</p>
      <button class="button" :disabled="!consent">Bật AI cho phiên này</button>
    </form>
    <details class="ai-timeout-config">
      <summary>Thời gian chờ AI (thử nghiệm, không tự retry)</summary>
      <label
        >Timeout text (giây)<input
          type="number"
          min="10"
          max="180"
          :value="aiTextTimeoutMs / 1000"
          @change="
            aiTextTimeoutMs =
              Math.max(
                10,
                Math.min(
                  180,
                  Number(($event.target as HTMLInputElement).value),
                ),
              ) * 1000
          " /></label
      ><label
        >Timeout ảnh (giây)<input
          type="number"
          min="10"
          max="180"
          :value="aiImageTimeoutMs / 1000"
          @change="
            aiImageTimeoutMs =
              Math.max(
                10,
                Math.min(
                  180,
                  Number(($event.target as HTMLInputElement).value),
                ),
              ) * 1000
          "
      /></label>
      <p class="helper">
        Mặc định 60s cho text, 90s cho ảnh; chưa phải kết quả đo latency Gemini
        thật. Proxy có trần riêng 60s/90s; chỉ BYOK có thể tăng cao hơn.
      </p>
    </details>
    <p class="helper">
      <a
        href="https://ai.google.dev/gemini-api/docs/terms"
        target="_blank"
        rel="noopener noreferrer"
        >Điều khoản Google</a
      >
      ·
      <a
        href="https://ai.google.dev/gemini-api/docs/rate-limits"
        target="_blank"
        rel="noopener noreferrer"
        >Xem hạn mức</a
      >
    </p>
  </section>
</template>
