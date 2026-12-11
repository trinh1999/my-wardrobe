import {
  AI_MODELS,
  type AiProvider,
  type ProviderTiming,
  type AiRequest,
} from "./types";
import { AiError, httpError, isSchemaComplexity, schemaError } from "./errors";
import { SYSTEM_PROMPT } from "./prompts";
import { jsonSchema } from "./validation";
export const MAX_AI_BYTES = 2_500_000;
export function geminiBody(request: AiRequest) {
  return {
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents: [
      {
        role: "user",
        parts: [
          { text: request.prompt },
          ...request.images.flatMap((image) => [
            { text: `ID: ${image.id}` },
            { inlineData: { mimeType: image.mimeType, data: image.data } },
          ]),
        ],
      },
    ],
    generationConfig: {
      responseMimeType: "application/json",
      responseJsonSchema: jsonSchema(request.task),
      temperature: 0.45,
      maxOutputTokens: 8192,
    },
  };
}
export function statusError(status: number) {
  return httpError(status).message;
}
export class GeminiProvider implements AiProvider {
  readonly identity: string;
  private config: {
    model: string;
    key?: string;
    proxyUrl?: string;
    accessToken?: string;
    timeoutMs?: number;
    textTimeoutMs?: number;
    imageTimeoutMs?: number;
  };
  constructor(config: {
    model: string;
    key?: string;
    proxyUrl?: string;
    accessToken?: string;
    timeoutMs?: number;
    textTimeoutMs?: number;
    imageTimeoutMs?: number;
  }) {
    this.config = config;
    this.identity = `gemini:${config.model}:${config.proxyUrl || "byok"}`;
  }
  async generate(
    request: AiRequest,
    signal?: AbortSignal,
    onTiming?: (timing: ProviderTiming) => void,
  ): Promise<unknown> {
    const timing: ProviderTiming = {
      serializeMs: 0,
      apiMs: 0,
      parseMs: 0,
      payloadBytes: 0,
    };
    if (
      !AI_MODELS.includes(request.model) ||
      request.model !== this.config.model
    )
      throw new Error("Model AI chưa được cho phép.");
    if (!navigator.onLine)
      throw new AiError(
        "network",
        "Thiết bị đang offline. Hãy dùng Phối nhanh — Offline.",
      );
    const proxy = this.config.proxyUrl;
    if (!proxy && !this.config.key)
      throw new Error("Chưa cấu hình key hoặc proxy AI cho phiên này.");
    if (proxy && new URL(proxy).protocol !== "https:")
      throw new Error("Proxy AI phải dùng HTTPS.");
    const serializationStart = performance.now();
    const body = JSON.stringify(proxy ? request : geminiBody(request));
    timing.payloadBytes = new TextEncoder().encode(body).length;
    timing.serializeMs = performance.now() - serializationStart;
    if (
      (request.task === "stylist" && request.images.length) ||
      (["verification", "refinement"].includes(request.task) &&
        (request.images.length > 6 ||
          !request.images.length ||
          new Set(request.images.map((i) => i.id)).size !==
            request.images.length))
    )
      throw new AiError(
        "payload",
        "Chế độ text không gửi ảnh; kiểm tra nâng cao tối đa 6 ảnh.",
      );
    if (timing.payloadBytes > MAX_AI_BYTES)
      throw new Error("Ảnh hoặc nội dung gửi AI vượt giới hạn dung lượng.");
    const controller = new AbortController();
    let timedOut = false;
    const abort = () => controller.abort();
    signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(
      () => {
        timedOut = true;
        controller.abort();
      },
      this.config.timeoutMs ??
        (request.images.length
          ? (this.config.imageTimeoutMs ?? 90000)
          : (this.config.textTimeoutMs ?? 60000)),
    );
    if (signal?.aborted) controller.abort();
    const apiStart = performance.now();
    try {
      const response = await fetch(
        proxy ||
          `https://generativelanguage.googleapis.com/v1beta/models/${request.model}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(proxy
              ? { Authorization: `Bearer ${this.config.accessToken || ""}` }
              : { "x-goog-api-key": this.config.key! }),
          },
          body,
          signal: controller.signal,
          credentials: "omit",
          redirect: "error",
          cache: "no-store",
        },
      );
      if (!response.ok) {
        let daily = false;
        if (response.status === 429 || response.status === 400) {
          const body = await response.text();
          if (body.length < 150000) {
            try {
              const error = JSON.parse(body);
              if (response.status === 400 && isSchemaComplexity(error))
                throw schemaError();
              daily =
                response.status === 429 &&
                /per.?day|daily/i.test(
                  JSON.stringify(error?.error?.details ?? []),
                );
            } catch (e) {
              if (e instanceof AiError) throw e;
              /* no raw response retained */
            }
          }
        }
        throw httpError(
          response.status,
          response.headers.get("Retry-After"),
          daily,
        );
      }
      const text = await response.text();
      if (text.length > 150_000)
        throw new Error("Phản hồi AI quá lớn. Chưa áp dụng kết quả.");
      timing.apiMs = performance.now() - apiStart;
      const parseStart = performance.now();
      let data: any;
      try {
        data = JSON.parse(text);
      } catch {
        throw new AiError("invalid-response", "AI trả JSON không hợp lệ.");
      }
      const output = data.candidates?.[0]?.content?.parts
        ?.filter((p: any) => !p.thought && typeof p.text === "string")
        .map((p: any) => p.text)
        .join("");
      if (!output)
        throw new Error(
          "AI không trả nội dung hoặc đã chặn ảnh. Chưa áp dụng kết quả.",
        );
      timing.parseMs = performance.now() - parseStart;
      return output;
    } catch (e) {
      if (timedOut)
        throw new AiError(
          "timeout",
          "AI phản hồi quá lâu. Đã hủy yêu cầu; chưa tự thử lại để tránh dùng quota trùng.",
        );
      if (controller.signal.aborted)
        throw new AiError("cancel", "Đã hủy yêu cầu AI.");
      if (e instanceof TypeError)
        throw new AiError(
          "network",
          "Không kết nối được AI. Kiểm tra Internet hoặc cấu hình proxy.",
        );
      throw e;
    } finally {
      if (!timing.apiMs) timing.apiMs = performance.now() - apiStart;
      onTiming?.(timing);
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
  }
}
