import { it, expect, vi, afterEach } from "vitest";
import { GeminiProvider, MAX_AI_BYTES } from "../../src/services/ai/gemini";
import {
  configureAi,
  currentProvider,
  clearAiSession,
  aiEnabled,
} from "../../src/services/ai/session";
import type { AiRequest } from "../../src/services/ai/types";
import { analysis, envelope } from "./fixtures";
const model = "gemini-3.5-flash-lite";
const input: AiRequest = {
  task: "analysis",
  model,
  prompt: "Phân tích ảnh",
  images: [{ id: "a", mimeType: "image/jpeg", data: "YWJj" }],
};
const provider = () =>
  new GeminiProvider({
    model,
    key: "TEST-ONLY-CANARY-NOT-A-KEY",
    timeoutMs: 10,
  });
vi.stubGlobal("navigator", { onLine: true });
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.stubGlobal("navigator", { onLine: true });
  clearAiSession();
});
it("uses header auth, structured schema and a whitelisted endpoint without query secret", async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json(envelope(analysis)));
  vi.stubGlobal("fetch", fetcher);
  expect(await provider().generate(input)).toBe(JSON.stringify(analysis));
  const [url, init] = fetcher.mock.calls[0]!;
  expect(url).toBe(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
  );
  expect(init.headers["x-goog-api-key"]).toContain("CANARY");
  expect(
    JSON.parse(init.body).generationConfig.responseJsonSchema,
  ).toHaveProperty("required");
  expect(init.body).not.toContain("CANARY");
  expect(init.cache).toBe("no-store");
});
it.each([
  [401, "xác thực"],
  [403, "xác thực"],
  [429, "quota"],
  [404, "Model"],
  [413, "dung lượng"],
  [500, "Dịch vụ"],
])(
  "translates HTTP %i without echoing upstream secrets",
  async (status, message) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("SECRET-UPSTREAM", { status })),
    );
    await expect(provider().generate(input)).rejects.toThrow(message);
  },
);
it("times out and aborts fetch", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (_url, init) =>
        new Promise((_, reject) =>
          init.signal.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          ),
        ),
    ),
  );
  await expect(provider().generate(input)).rejects.toThrow("quá lâu");
});
it.each(["30", new Date(1700000030000).toUTCString(), "invalid", null])(
  "reports HTTP 503 and Retry-After %s without retrying or exposing upstream text",
  async (retry) => {
    vi.spyOn(Date, "now").mockReturnValue(1700000000000);
    const fetcher = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 503,
            status: "UNAVAILABLE",
            message:
              "This model is currently experiencing high demand. SECRET-UPSTREAM",
          },
        }),
        { status: 503, headers: retry ? { "Retry-After": retry } : {} },
      ),
    );
    vi.stubGlobal("fetch", fetcher);
    const error = await provider()
      .generate(input)
      .catch((e) => e);
    expect(error.kind).toBe("server");
    expect(error.message).toContain("HTTP 503");
    expect(error.message).not.toContain("SECRET");
    expect(error.retryAt).toBe(
      retry && retry !== "invalid" ? 1700000030000 : undefined,
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
  },
);
it("cancels explicitly and detects offline without a network request", async () => {
  const fetcher = vi.fn(
    (_url, init) =>
      new Promise((_, reject) => {
        if (init.signal.aborted)
          reject(new DOMException("aborted", "AbortError"));
      }),
  );
  vi.stubGlobal("fetch", fetcher);
  const controller = new AbortController();
  controller.abort();
  await expect(provider().generate(input, controller.signal)).rejects.toThrow(
    "Đã hủy",
  );
  vi.stubGlobal("navigator", { onLine: false });
  fetcher.mockClear();
  await expect(provider().generate(input)).rejects.toThrow("offline");
  expect(fetcher).not.toHaveBeenCalled();
});
it("rejects oversized payload, invalid JSON, blocked output, and unavailable model", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  await expect(
    provider().generate({ ...input, prompt: "a".repeat(MAX_AI_BYTES) }),
  ).rejects.toThrow("dung lượng");
  expect(fetcher).not.toHaveBeenCalled();
  fetcher.mockResolvedValue(new Response("{"));
  await expect(provider().generate(input)).rejects.toThrow("JSON");
  fetcher.mockResolvedValue(Response.json({ candidates: [] }));
  await expect(provider().generate(input)).rejects.toThrow("không trả");
  await expect(
    provider().generate({ ...input, model: "obsolete" as any }),
  ).rejects.toThrow("Model");
});
it("requires consent and HTTPS authenticated proxy; session can be forgotten", () => {
  expect(aiEnabled.value).toBe(false);
  expect(() => configureAi(model, { key: "test" }, false)).toThrow("đồng ý");
  for (const proxyUrl of [
    "http://a/v1/ai",
    "https://a/other",
    "https://a/v1/ai?token=secret",
  ])
    expect(() =>
      configureAi(model, { proxyUrl, accessToken: "test" }, true),
    ).toThrow("HTTPS");
  expect(() =>
    configureAi(model, { proxyUrl: "https://a/v1/ai" }, true),
  ).toThrow("token");
  configureAi(model, { key: "TEST-ONLY-CANARY-NOT-A-KEY" }, true);
  expect(currentProvider()).toBeInstanceOf(GeminiProvider);
  clearAiSession();
  expect(() => currentProvider()).toThrow("chưa bật");
});
it("proxy sends the user JWT to the exact configured endpoint and never sends a Google key", async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json(envelope(analysis)));
  vi.stubGlobal("fetch", fetcher);
  const p = new GeminiProvider({
    model,
    proxyUrl: "https://stylist.example.com/v1/ai",
    accessToken: "JWT-TEST-ONLY",
  });
  await p.generate(input);
  const [url, init] = fetcher.mock.calls[0]!;
  expect(url).toBe("https://stylist.example.com/v1/ai");
  expect(init.headers.Authorization).toBe("Bearer JWT-TEST-ONLY");
  expect(init.headers["x-goog-api-key"]).toBeUndefined();
  expect(JSON.parse(init.body)).toEqual(input);
});
