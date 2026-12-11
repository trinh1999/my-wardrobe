export type AiErrorKind =
  | "timeout"
  | "network"
  | "bad-request"
  | "schema"
  | "auth"
  | "quota"
  | "server"
  | "model"
  | "invalid-response"
  | "cancel"
  | "payload";
export class AiError extends Error {
  kind: AiErrorKind;
  retryAt?: number;
  dailyQuota: boolean;
  constructor(
    kind: AiErrorKind,
    message: string,
    retryAt?: number,
    dailyQuota = false,
  ) {
    super(message);
    this.name = "AiError";
    this.kind = kind;
    this.retryAt = retryAt;
    this.dailyQuota = dailyQuota;
  }
}
// Inspect only known patterns; never expose or persist raw upstream error text.
export function isSchemaComplexity(value: unknown): boolean {
  if (!value || typeof value !== "object" || !("error" in value)) return false;
  const error = value.error;
  if (error === "AI_SCHEMA_COMPLEXITY") return true;
  if (
    !error ||
    typeof error !== "object" ||
    !("message" in error) ||
    typeof error.message !== "string"
  )
    return false;
  return /schema[\s\S]*(too many states|too much branching|too complex|complexity)/i.test(
    error.message,
  );
}
export function schemaError() {
  return new AiError(
    "schema",
    "Gemini từ chối cấu trúc phản hồi quá phức tạp (HTTP 400). Chưa tự thử lại; bản gốc vẫn được giữ.",
  );
}
export function retryAfter(
  value: string | null,
  now = Date.now(),
): number | undefined {
  if (!value) return;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0)
    return now + Math.min(seconds, 86400) * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date)
    ? Math.max(now, Math.min(date, now + 86400000))
    : undefined;
}
export function httpError(
  status: number,
  retry?: string | null,
  daily = false,
) {
  if (status === 429)
    return new AiError(
      "quota",
      daily
        ? "Đã hết quota ngày của AI. Đã dừng; hãy tiếp tục sau khi quota được cấp lại."
        : "Đã chạm giới hạn request hoặc hết quota AI. Đã dừng; chờ hạn mức rồi tiếp tục hoặc dùng Phối nhanh — Offline.",
      retryAfter(retry ?? null) ?? Date.now() + 60000,
      daily,
    );
  if (status === 401 || status === 403)
    return new AiError(
      "auth",
      "Không xác thực được AI. Kiểm tra key hoặc phiên đăng nhập proxy.",
    );
  if (status === 404)
    return new AiError(
      "model",
      "Model AI chưa khả dụng cho project này. Kiểm tra cấu hình model.",
    );
  if (status === 400)
    return new AiError(
      "bad-request",
      "AI từ chối nội dung hoặc cấu trúc yêu cầu (HTTP 400). Kiểm tra model và cấu hình; chưa tự thử lại.",
    );
  if (status === 413)
    return new AiError(
      "payload",
      "Ảnh hoặc nội dung gửi AI vượt giới hạn dung lượng.",
    );
  if (status === 503)
    return new AiError(
      "server",
      "Dịch vụ AI tạm thời không khả dụng hoặc quá tải (HTTP 503). Chưa nhận được kết quả; hãy chờ rồi thử lại. Ứng dụng không tự gửi lại yêu cầu.",
      retryAfter(retry ?? null),
    );
  if (status === 504)
    return new AiError(
      "timeout",
      "Proxy chờ AI quá lâu (timeout). Chưa tự thử lại để tránh dùng quota trùng.",
    );
  return new AiError(
    "server",
    "Dịch vụ AI đang gặp lỗi máy chủ. Hãy thử lại sau hoặc dùng Phối nhanh — Offline.",
  );
}
