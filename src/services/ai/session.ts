import { ref } from "vue";
import { GeminiProvider } from "./gemini";
import { AI_MODELS, type AiModel } from "./types";
export const aiTextTimeoutMs = ref(60000),
  aiImageTimeoutMs = ref(90000);
// Credentials deliberately live in this module closure only. Never put them in Pinia/DB/storage.
let credentials: { key?: string; proxyUrl?: string; accessToken?: string } = {};
export const aiEnabled = ref(false),
  aiModel = ref<AiModel>(AI_MODELS[0]);
export function configureAi(
  model: AiModel,
  config: typeof credentials,
  consented: boolean,
) {
  clearAiSession();
  if (!consented)
    throw new Error(
      "Cần đồng ý gửi ảnh và metadata tới Google trước khi bật AI.",
    );
  if (!AI_MODELS.includes(model)) throw new Error("Model không được hỗ trợ.");
  if (config.proxyUrl) {
    const url = new URL(config.proxyUrl);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== "/v1/ai"
    )
      throw new Error(
        "Proxy phải là HTTPS với đường dẫn /v1/ai, không chứa token trong URL.",
      );
    if (!config.accessToken?.trim())
      throw new Error("Cần token đăng nhập người dùng cho proxy.");
  } else if (!config.key?.trim())
    throw new Error("Cần nhập key cá nhân trong phiên này.");
  credentials = { ...config };
  aiModel.value = model;
  aiEnabled.value = true;
}
export function clearAiSession() {
  credentials = {};
  aiEnabled.value = false;
}
export function currentProvider(model: AiModel = aiModel.value) {
  if (!aiEnabled.value)
    throw new Error(
      "AI chưa bật. Mở Cài đặt AI và đồng ý chia sẻ ảnh trước khi sử dụng.",
    );
  return new GeminiProvider({
    model,
    textTimeoutMs: aiTextTimeoutMs.value,
    imageTimeoutMs: aiImageTimeoutMs.value,
    ...credentials,
  });
}
