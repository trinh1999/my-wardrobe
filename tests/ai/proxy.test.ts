import { it, expect, vi, afterEach } from "vitest";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
import worker, {
  handleRequest,
  authenticate,
  type Env,
} from "../../infra/worker/index";
import { envelope, analysis } from "./fixtures";
const input = {
  task: "analysis",
  model: "gemini-3.5-flash-lite",
  prompt: "Phân tích áo",
  images: [{ id: "top", mimeType: "image/jpeg", data: "YWJj" }],
};
const env = (): Env => ({
  GEMINI_API_KEY: "SERVER-SECRET-CANARY",
  ALLOWED_ORIGIN: "https://wardrobe.example.com",
  TEAM_DOMAIN: `https://t-${crypto.randomUUID()}.cloudflareaccess.com`,
  ACCESS_AUD: "wardrobe-aud",
  ALLOWED_EMAILS: "owner@example.com",
  USER_RATE_LIMITER: { limit: vi.fn().mockResolvedValue({ success: true }) },
  GLOBAL_RATE_LIMITER: { limit: vi.fn().mockResolvedValue({ success: true }) },
});
const req = (
  body: unknown = input,
  token?: string,
  url = "https://stylist.example.com/v1/ai",
) =>
  new Request(url, {
    method: "POST",
    headers: {
      Origin: "https://wardrobe.example.com",
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(body),
  });
it("preserves upstream 503 and Retry-After without forwarding its raw error or retrying", async () => {
  const fetcher = vi.fn().mockResolvedValue(
    new Response("SECRET-UPSTREAM high demand", {
      status: 503,
      headers: { "Retry-After": "30" },
    }),
  );
  vi.stubGlobal("fetch", fetcher);
  const response = await handleRequest(req(), env(), async () => "user");
  expect(response.status).toBe(503);
  expect(response.headers.get("Retry-After")).toBe("30");
  expect(response.headers.get("Access-Control-Expose-Headers")).toBe(
    "Retry-After",
  );
  expect(await response.json()).toEqual({ error: "AI_UNAVAILABLE" });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it("requires authentication independently of allowed CORS origin", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const result = await worker.fetch(req(), env());
  expect(result.status).toBe(401);
  expect(fetcher).not.toHaveBeenCalled();
});
it("validates RS256 signature, issuer, audience, expiry and email allowlist against JWKS", async () => {
  const e = env(),
    { publicKey, privateKey } = await generateKeyPair("RS256", {
      extractable: true,
    });
  const key = { ...(await exportJWK(publicKey)), kid: "test", alg: "RS256" };
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(Response.json({ keys: [key] })),
  );
  const token = async (changes: Record<string, unknown> = {}) =>
    new SignJWT({ email: "owner@example.com", ...changes })
      .setProtectedHeader({ alg: "RS256", kid: "test" })
      .setSubject("user-1")
      .setIssuer(e.TEAM_DOMAIN)
      .setAudience("wardrobe-aud")
      .setExpirationTime("2m")
      .sign(privateKey);
  expect(await authenticate(req(input, await token()), e)).toBe("user-1");
  await expect(
    authenticate(req(input, await token({ email: "stranger@example.com" })), e),
  ).rejects.toThrow("allowed");
  const wrongAud = await new SignJWT({ email: "owner@example.com" })
    .setProtectedHeader({ alg: "RS256", kid: "test" })
    .setSubject("user-1")
    .setIssuer(e.TEAM_DOMAIN)
    .setAudience("other-app")
    .setExpirationTime("2m")
    .sign(privateKey);
  await expect(authenticate(req(input, wrongAud), e)).rejects.toThrow();
  const expired = await new SignJWT({ email: "owner@example.com" })
    .setProtectedHeader({ alg: "RS256", kid: "test" })
    .setSubject("user-1")
    .setIssuer(e.TEAM_DOMAIN)
    .setAudience(e.ACCESS_AUD)
    .setExpirationTime(1)
    .sign(privateKey);
  await expect(authenticate(req(input, expired), e)).rejects.toThrow();
  await expect(
    authenticate(req(input, (await token()).slice(0, -5) + "wrong"), e),
  ).rejects.toThrow();
});
it("Worker entry point ignores Cloudflare context as verifier and calls only allowed upstream", async () => {
  const e = env(),
    { publicKey, privateKey } = await generateKeyPair("RS256", {
      extractable: true,
    });
  const jwk = { ...(await exportJWK(publicKey)), kid: "entry", alg: "RS256" };
  const token = await new SignJWT({ email: "owner@example.com" })
    .setProtectedHeader({ alg: "RS256", kid: "entry" })
    .setSubject("user")
    .setIssuer(e.TEAM_DOMAIN)
    .setAudience(e.ACCESS_AUD)
    .setExpirationTime("2m")
    .sign(privateKey);
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes("/certs")) return Response.json({ keys: [jwk] });
    expect(url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
    );
    expect((init!.headers as any)["x-goog-api-key"]).toBe(e.GEMINI_API_KEY);
    expect(init!.body).not.toContain(e.GEMINI_API_KEY);
    return Response.json(envelope(analysis));
  });
  vi.stubGlobal("fetch", fetcher);
  const result = await (worker.fetch as any)(req(input, token), e, {
    waitUntil: vi.fn(),
  });
  expect(result.status).toBe(200);
  expect(await result.text()).not.toContain(e.GEMINI_API_KEY);
  expect(e.USER_RATE_LIMITER.limit).toHaveBeenCalledWith({ key: "user" });
});
it("enforces both per-user and project request budgets before calling upstream", async () => {
  for (const binding of ["USER_RATE_LIMITER", "GLOBAL_RATE_LIMITER"] as const) {
    const e = env();
    vi.mocked(e[binding].limit).mockResolvedValue({ success: false });
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    expect((await handleRequest(req(), e, async () => "user")).status).toBe(
      429,
    );
    expect(fetcher).not.toHaveBeenCalled();
  }
});
it("rejects unlisted paths, models, URLs/tools, large/chunked bodies and excessive images", async () => {
  const e = env(),
    verify = async () => "user",
    fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  expect(
    (await handleRequest(req(input, undefined, "https://x/admin"), e, verify))
      .status,
  ).toBe(404);
  for (const body of [
    { ...input, model: "unapproved" },
    { ...input, url: "https://attacker.example" },
    { ...input, tools: [] },
    { ...input, images: Array(25).fill(input.images[0]) },
  ])
    expect((await handleRequest(req(body), e, verify)).status).toBe(400);
  expect(
    (
      await handleRequest(
        req({ ...input, prompt: "a".repeat(2_500_001) }),
        e,
        verify,
      )
    ).status,
  ).toBe(413);
  expect(fetcher).not.toHaveBeenCalled();
});
it("does not echo upstream authentication errors or secrets", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(new Response("SERVER-SECRET-CANARY", { status: 403 })),
  );
  const result = await handleRequest(req(), env(), async () => "user");
  expect(result.status).toBe(403);
  expect(await result.text()).not.toContain("CANARY");
});
it("login is an explicit authenticated route and does not trust Origin or unsigned assertions", async () => {
  const e = env();
  const response = await worker.fetch(
    new Request("https://stylist.example.com/login", {
      headers: { "Cf-Access-Jwt-Assertion": "unsigned.fake.token" },
    }),
    e,
  );
  expect(response.status).toBe(401);
  expect(await response.text()).not.toContain("unsigned.fake.token");
});
it("accepts text-only stylist, rejects stylist images and caps verification at six while preserving Retry-After", async () => {
  const e = env(),
    verify = async () => "user",
    fetcher = vi
      .fn()
      .mockImplementation(async () => Response.json(envelope(analysis)));
  vi.stubGlobal("fetch", fetcher);
  expect(
    (
      await handleRequest(
        req({ ...input, task: "stylist", images: [] }),
        e,
        verify,
      )
    ).status,
  ).toBe(200);
  expect(
    (await handleRequest(req({ ...input, task: "stylist" }), e, verify)).status,
  ).toBe(400);
  expect(
    (await handleRequest(req({ ...input, task: "refinement" }), e, verify))
      .status,
  ).toBe(200);
  const refinementBody = JSON.parse(fetcher.mock.calls.at(-1)![1].body);
  expect(
    refinementBody.generationConfig.responseJsonSchema.properties,
  ).toHaveProperty("originalItemIds");
  expect(
    (
      await handleRequest(
        req({ ...input, task: "refinement", images: [] }),
        e,
        verify,
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await handleRequest(
        req({
          ...input,
          task: "refinement",
          images: Array(7).fill(input.images[0]),
        }),
        e,
        verify,
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await handleRequest(
        req({
          ...input,
          task: "refinement",
          images: Array(2).fill(input.images[0]),
        }),
        e,
        verify,
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await handleRequest(
        req({
          ...input,
          task: "verification",
          images: Array(7).fill(input.images[0]),
        }),
        e,
        verify,
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await handleRequest(
        req({ ...input, task: "verification", images: [] }),
        e,
        verify,
      )
    ).status,
  ).toBe(400);
  fetcher.mockResolvedValue(
    new Response("", { status: 429, headers: { "Retry-After": "120" } }),
  );
  const limited = await handleRequest(req(), e, verify);
  expect(limited.status).toBe(429);
  expect(limited.headers.get("Retry-After")).toBe("120");
  expect(limited.headers.get("Access-Control-Expose-Headers")).toBe(
    "Retry-After",
  );
  fetcher.mockResolvedValue(new Response("", { status: 400 }));
  expect((await handleRequest(req(), e, verify)).status).toBe(400);
});
it("uses the lightweight schema upstream and relays only a safe schema-complexity code", async () => {
  const fetcher = vi.fn().mockResolvedValue(
    Response.json(
      {
        error: {
          code: 400,
          status: "INVALID_ARGUMENT",
          message:
            "The specified schema produces a constraint that has too many states for serving. SECRET-UPSTREAM",
        },
      },
      { status: 400 },
    ),
  );
  vi.stubGlobal("fetch", fetcher);
  const response = await handleRequest(
    req({ ...input, task: "refinement" }),
    env(),
    async () => "user",
  );
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: "AI_SCHEMA_COMPLEXITY" });
  expect(fetcher).toHaveBeenCalledTimes(1);
  const schema = JSON.parse(fetcher.mock.calls[0]![1].body).generationConfig
    .responseJsonSchema;
  expect(JSON.stringify(schema)).not.toMatch(
    /"(?:maxItems|minItems|minimum|maximum)":/,
  );
});
