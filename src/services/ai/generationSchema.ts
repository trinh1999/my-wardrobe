// Gemini compiles this schema into a decoding grammar. Count bounds on nested
// arrays multiply states; keep those rules in descriptions + strict local Zod validation.
// This projection is only for the request, never for validation, storage or backups.
export function generationSchema(
  schema: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  if (schema.type !== undefined) result.type = schema.type;
  if (schema.enum !== undefined) result.enum = schema.enum;
  if (schema.const !== undefined) result.enum = [schema.const];
  const rules: string[] = [];
  if (typeof schema.description === "string") rules.push(schema.description);
  if (schema.maxItems !== undefined)
    rules.push(`Tối đa ${schema.maxItems} phần tử.`);
  if (schema.minItems !== undefined)
    rules.push(`Ít nhất ${schema.minItems} phần tử.`);
  if (schema.maxLength !== undefined)
    rules.push(`Tối đa ${schema.maxLength} ký tự.`);
  if (schema.minLength !== undefined)
    rules.push(`Ít nhất ${schema.minLength} ký tự.`);
  if (schema.minimum !== undefined) rules.push(`Giá trị >= ${schema.minimum}.`);
  if (schema.maximum !== undefined) rules.push(`Giá trị <= ${schema.maximum}.`);
  if (schema.pattern !== undefined) rules.push(`Định dạng: ${schema.pattern}.`);
  if (rules.length) result.description = rules.join(" ");
  if (schema.properties)
    result.properties = Object.fromEntries(
      Object.entries(
        schema.properties as Record<string, Record<string, unknown>>,
      ).map(([key, value]) => [key, generationSchema(value)]),
    );
  if (schema.required) result.required = schema.required;
  if (schema.items)
    result.items = generationSchema(schema.items as Record<string, unknown>);
  if (typeof schema.additionalProperties === "boolean")
    result.additionalProperties = schema.additionalProperties;
  if (Array.isArray(schema.anyOf)) {
    const branches = schema.anyOf.map((branch) => generationSchema(branch));
    // Zod nullable strings become simple type unions, without an extra grammar branch.
    if (
      branches.every(
        (branch) =>
          typeof branch.type === "string" &&
          Object.keys(branch).every(
            (key) => key === "type" || key === "description",
          ),
      )
    ) {
      result.type = [...new Set(branches.map((branch) => branch.type))];
      const hints = branches
        .map((branch) => branch.description)
        .filter(Boolean);
      if (hints.length)
        result.description = [result.description, ...hints]
          .filter(Boolean)
          .join(" ");
    } else result.anyOf = branches;
  }
  return result;
}
