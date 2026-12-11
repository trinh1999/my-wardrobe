import { createRemoteJWKSet, jwtVerify } from "jose";
import { z } from "zod";
import { AI_MODELS } from "../../src/services/ai/types";
import { geminiBody, MAX_AI_BYTES } from "../../src/services/ai/gemini";
import { isSchemaComplexity } from "../../src/services/ai/errors";
export interface Env {
  GEMINI_API_KEY: string;
  ALLOWED_ORIGIN: string;
  TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  ALLOWED_EMAILS: string;
  USER_RATE_LIMITER: {
    limit(input: { key: string }): Promise<{ success: boolean }>;
  };
  GLOBAL_RATE_LIMITER: {
    limit(input: { key: string }): Promise<{ success: boolean }>;
  };
}
const inputSchema = z
  .object({
    task: z.enum(["analysis", "stylist", "verification", "refinement"]),
    model: z.enum(AI_MODELS),
    prompt: z.string().min(1).max(60000),
    images: z
      .array(
        z
          .object({
            id: z.string().min(1).max(100),
            mimeType: z.literal("image/jpeg"),
            data: z
              .string()
              .min(4)
              .max(300000)
              .regex(/^[A-Za-z0-9+/]+={0,2}$/),
          })
          .strict(),
      )
      .max(6),
  })
  .strict();
const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
export async function authenticate(request: Request, env: Env) {
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(env.TEAM_DOMAIN))
    throw new Error("Invalid issuer configuration");
  const bearer = request.headers.get("Authorization");
  const token = bearer?.startsWith("Bearer ")
    ? bearer.slice(7)
    : request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token || token.length > 16000) throw new Error("Missing authentication");
  let jwks = keySets.get(env.TEAM_DOMAIN);
  if (!jwks) {
    jwks = createRemoteJWKSet(
      new URL(`${env.TEAM_DOMAIN}/cdn-cgi/access/certs`),
    );
    keySets.set(env.TEAM_DOMAIN, jwks);
  }
  const { payload } = await jwtVerify(token, jwks, {
    issuer: env.TEAM_DOMAIN,
    audience: env.ACCESS_AUD,
    algorithms: ["RS256"],
    requiredClaims: ["exp", "sub", "email", "iss", "aud"],
  });
  if (
    typeof payload.email !== "string" ||
    !env.ALLOWED_EMAILS.split(",")
      .map((s) => s.trim().toLowerCase())
      .includes(payload.email.toLowerCase())
  )
    throw new Error("Identity not allowed");
  return String(payload.sub);
}
async function limitedBody(
  stream: ReadableStream<Uint8Array> | null,
  limit: number,
) {
  if (!stream) throw new Error("Missing body");
  const reader = stream.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      size += result.value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new Error("Payload too large");
      }
      chunks.push(result.value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(body);
}
export async function handleRequest(
  request: Request,
  env: Env,
  verify = authenticate,
): Promise<Response> {
  const cors = {
    "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN,
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Expose-Headers": "Retry-After",
    Vary: "Origin",
    "Cache-Control": "no-store",
  };
  const reply = (status: number, message: string) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  const url = new URL(request.url);
  // Protect /login with Access at the edge. /v1/ai verifies the issued JWT itself,
  // so browser CORS preflight and Bearer authentication reach this Worker.
  if (url.pathname === "/login" && request.method === "GET" && !url.search) {
    try {
      await authenticate(request, env);
    } catch {
      return new Response("Cần đăng nhập Cloudflare Access.", {
        status: 401,
        headers: { "Cache-Control": "no-store" },
      });
    }
    return new Response(
      "<!doctype html><html lang=vi><meta charset=utf-8><meta name=viewport content='width=device-width, initial-scale=1'><title>Đăng nhập AI</title><h1>Đã đăng nhập</h1><p>Trong công cụ phát triển của trình duyệt, mở Application → Cookies của host này, sao chép giá trị CF_Authorization. Dán vào ô Token đăng nhập người dùng trong My Wardrobe. Không chia sẻ token qua chat. Token chỉ dùng trong phiên và sẽ hết hạn theo chính sách Access.</p></html>",
      {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Content-Security-Policy":
            "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
          "Referrer-Policy": "no-referrer",
        },
      },
    );
  }
  if (url.pathname !== "/v1/ai" || url.search)
    return reply(404, "Endpoint không được hỗ trợ.");
  if (request.headers.get("Origin") !== env.ALLOWED_ORIGIN)
    return reply(403, "Origin không được cho phép.");
  if (request.method === "OPTIONS")
    return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return reply(405, "Chỉ hỗ trợ POST.");
  if (
    !env.GEMINI_API_KEY ||
    !env.ACCESS_AUD ||
    !env.ALLOWED_EMAILS ||
    !env.USER_RATE_LIMITER ||
    !env.GLOBAL_RATE_LIMITER
  )
    return reply(503, "Proxy chưa cấu hình đầy đủ.");
  let subject: string;
  try {
    subject = await verify(request, env);
  } catch {
    return reply(401, "Cần đăng nhập hợp lệ.");
  }
  if (
    !(await env.USER_RATE_LIMITER.limit({ key: subject })).success ||
    !(await env.GLOBAL_RATE_LIMITER.limit({ key: "gemini-project" })).success
  )
    return reply(429, "Đã đạt hạn mức proxy.");
  if (!request.headers.get("Content-Type")?.startsWith("application/json"))
    return reply(415, "Chỉ nhận JSON.");
  if (Number(request.headers.get("Content-Length") ?? 0) > MAX_AI_BYTES)
    return reply(413, "Payload quá lớn.");
  let value: unknown;
  try {
    value = JSON.parse(await limitedBody(request.body, MAX_AI_BYTES));
  } catch {
    return reply(413, "Payload không hợp lệ hoặc quá lớn.");
  }
  const input = inputSchema.safeParse(value);
  if (!input.success) return reply(400, "Task, model hoặc ảnh không hợp lệ.");
  if (input.data.task === "analysis" && input.data.images.length !== 1)
    return reply(400, "Phân tích mỗi lần một ảnh.");
  if (input.data.task === "stylist" && input.data.images.length)
    return reply(400, "Phối từ hồ sơ không nhận ảnh.");
  if (
    ["verification", "refinement"].includes(input.data.task) &&
    (!input.data.images.length ||
      new Set(input.data.images.map((i) => i.id)).size !==
        input.data.images.length)
  )
    return reply(400, "Kiểm tra hình ảnh cần ảnh đã chọn.");
  try {
    const upstream = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${input.data.model}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": env.GEMINI_API_KEY,
        },
        body: JSON.stringify(geminiBody(input.data)),
        signal: AbortSignal.any([
          request.signal,
          AbortSignal.timeout(input.data.images.length ? 90000 : 60000),
        ]),
        redirect: "error",
      },
    );
    if (upstream.status === 429 || upstream.status === 503) {
      const retry = upstream.headers.get("Retry-After");
      return new Response(
        JSON.stringify({
          error:
            upstream.status === 429 ? "Đã đạt quota AI." : "AI_UNAVAILABLE",
        }),
        {
          status: upstream.status,
          headers: {
            ...cors,
            "Content-Type": "application/json",
            ...(retry ? { "Retry-After": retry } : {}),
          },
        },
      );
    }
    if (upstream.status === 400) {
      const body = await limitedBody(upstream.body, 150000);
      try {
        if (isSchemaComplexity(JSON.parse(body)))
          return reply(400, "AI_SCHEMA_COMPLEXITY");
      } catch {
        /* Keep malformed/raw upstream errors private. */
      }
    }
    if (!upstream.ok)
      return reply(
        [400, 401, 403, 404, 413, 429, 504].includes(upstream.status)
          ? upstream.status
          : 502,
        "Google chưa xử lý được yêu cầu.",
      );
    const body = await limitedBody(upstream.body, 150000);
    JSON.parse(body);
    return new Response(body, {
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (error) {
    if (
      error instanceof Error &&
      ["TimeoutError", "AbortError"].includes(error.name)
    )
      return reply(504, "Proxy đã timeout hoặc yêu cầu bị hủy.");
    return reply(502, "Proxy không kết nối được Google.");
  }
}
export default {
  fetch: (request: Request, env: Env) => handleRequest(request, env),
};
