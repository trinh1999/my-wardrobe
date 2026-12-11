import { it, expect, vi, afterEach } from "vitest";
import { z } from "zod";
import {
  analysisSchema,
  stylistSchema,
  smartRefinementSchema,
  lookSchema,
  jsonSchema,
} from "../../src/services/ai/validation";
import { generationSchema } from "../../src/services/ai/generationSchema";
import { GeminiProvider, geminiBody } from "../../src/services/ai/gemini";
import { isSchemaComplexity } from "../../src/services/ai/errors";
import { analysis, look } from "./fixtures";
const model = "gemini-3.5-flash-lite";
const message =
  "The specified schema produces a constraint that has too many states for serving. Typical causes of this error are schemas with lots of text, schemas with long array length limits.";
const upstream = {
  error: {
    code: 400,
    status: "INVALID_ARGUMENT",
    message: message + " SECRET-UPSTREAM-CANARY",
  },
};
function nodes(schema: Record<string, any>): Record<string, any>[] {
  return [
    schema,
    ...Object.values(schema.properties ?? {}).flatMap((s) => nodes(s as any)),
    ...(schema.items ? nodes(schema.items) : []),
    ...(schema.anyOf ?? []).flatMap(nodes),
  ];
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it.each(["analysis", "stylist", "verification", "refinement"] as const)(
  "sends a lightweight %s contract, with every field/required key and local bounds unchanged",
  (task) => {
    const strict =
      task === "analysis"
        ? analysisSchema
        : task === "refinement"
          ? smartRefinementSchema
          : stylistSchema;
    const raw = z.toJSONSchema(strict),
      before = structuredClone(raw);
    const wire = jsonSchema(task);
    for (const node of nodes(wire)) {
      for (const key of [
        "minItems",
        "maxItems",
        "minLength",
        "maxLength",
        "minimum",
        "maximum",
        "pattern",
        "anyOf",
        "const",
        "$schema",
      ])
        expect(node).not.toHaveProperty(key);
    }
    expect(nodes(raw).some((n) => n.maxItems !== undefined)).toBe(true);
    expect(wire.properties).toBeTruthy();
    expect(wire.required).toEqual(raw.required);
    expect(Object.keys(wire.properties as object)).toEqual(
      Object.keys(raw.properties!),
    );
    expect(raw).toEqual(before);
    expect(wire.description).toBeUndefined();
  },
);
it("preserves nullable fields, action/goal enums and schema version in the generated shape", () => {
  const wire = jsonSchema("refinement") as any;
  expect(
    wire.properties.stylingActions.items.properties.alternativeGroup.type,
  ).toEqual(["string", "null"]);
  expect(wire.properties.responseSchemaVersion.enum).toEqual([2]);
  expect(wire.properties.refinementGoal.enum).toEqual([
    "keep",
    "accessories",
    "fashion",
    "creative",
    "custom",
  ]);
  expect(wire.properties.stylingActions.description).toContain("8");
  expect(
    wire.properties.stylingActions.items.properties.priority.description,
  ).toContain("3");
  expect(wire.properties.stylingActions.items.properties.type.enum).toContain(
    "french_tuck",
  );
  // A property called maxItems is data; only schema keywords are projected.
  expect(
    (
      generationSchema({
        type: "object",
        properties: { maxItems: { type: "string", maxLength: 10 } },
      }).properties as any
    ).maxItems.type,
  ).toBe("string");
});
it("keeps strict string/array/score rules in local schemas after removing grammar bounds", () => {
  expect(
    analysisSchema.safeParse({ ...analysis, name: "x".repeat(121) }).success,
  ).toBe(false);
  expect(
    lookSchema.safeParse({ ...look(), itemIds: Array(9).fill("top") }).success,
  ).toBe(false);
  expect(lookSchema.safeParse({ ...look(), score: 101 }).success).toBe(false);
  expect(jsonSchema("refinement")).not.toBe(smartRefinementSchema);
});
it.each([upstream, { error: "AI_SCHEMA_COMPLEXITY" }])(
  "classifies upstream/proxy schema errors without exposing text or retrying",
  async (error) => {
    vi.stubGlobal("navigator", { onLine: true });
    const fetcher = vi
      .fn()
      .mockResolvedValue(Response.json(error, { status: 400 }));
    vi.stubGlobal("fetch", fetcher);
    const provider = new GeminiProvider({ model, key: "TEST-KEY" });
    const rejected = await provider
      .generate({
        task: "refinement",
        model,
        prompt: "Review outfit",
        images: [{ id: "top", mimeType: "image/jpeg", data: "YWJj" }],
      })
      .catch((e) => e);
    expect(rejected.kind).toBe("schema");
    expect(rejected.message).toContain("cấu trúc phản hồi quá phức tạp");
    expect(rejected.message).not.toContain("SECRET");
    expect(fetcher).toHaveBeenCalledTimes(1);
  },
);
it("does not misclassify generic HTTP 400 or malformed/success responses as a schema error", async () => {
  expect(isSchemaComplexity({ error: { message: "Invalid key SECRET" } })).toBe(
    false,
  );
  expect(
    isSchemaComplexity({ error: { message: "Schema field missing" } }),
  ).toBe(false);
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(new Response("SECRET broken JSON", { status: 400 })),
  );
  const e = await new GeminiProvider({ model, key: "TEST" })
    .generate({ task: "stylist", model, prompt: "Review", images: [] })
    .catch((e) => e);
  expect(e.kind).toBe("bad-request");
  expect(e.message).not.toContain("SECRET");
});
it("records the old bounds responsible for grammar expansion in the actual request path", () => {
  const raw = z.toJSONSchema(smartRefinementSchema);
  const rawNodes = nodes(raw),
    wire = geminiBody({
      task: "refinement",
      model,
      prompt: "Review",
      images: [],
    }).generationConfig.responseJsonSchema;
  const counts = (list: Record<string, any>[]) => ({
    arrays: list.filter((n) => n.type === "array").length,
    arrayBounds: list.reduce(
      (sum, n) =>
        sum +
        Number(n.minItems !== undefined) +
        Number(n.maxItems !== undefined),
      0,
    ),
    numericBounds: list.reduce(
      (sum, n) =>
        sum + Number(n.minimum !== undefined) + Number(n.maximum !== undefined),
      0,
    ),
    unionBranches: list.reduce((sum, n) => sum + (n.anyOf?.length ?? 0), 0),
  });
  expect(counts(rawNodes).arrayBounds).toBeGreaterThan(10);
  expect(counts(nodes(wire)).arrayBounds).toBe(0);
  console.info(
    "Refinement schema metrics (not Gemini compiler states):",
    JSON.stringify({
      before: {
        bytes: new TextEncoder().encode(JSON.stringify(raw)).length,
        ...counts(rawNodes),
      },
      after: {
        bytes: new TextEncoder().encode(JSON.stringify(wire)).length,
        ...counts(nodes(wire)),
      },
    }),
  );
});
