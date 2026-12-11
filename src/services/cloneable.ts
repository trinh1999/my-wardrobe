import { toRaw } from "vue";

/** Snapshot Vue state for IndexedDB without losing native structured-clone types. */
export function toPlainData<T>(value: T): T {
  const seen = new WeakMap<object, unknown>();

  function unwrap(input: unknown): unknown {
    if (input === null || typeof input !== "object") return input;
    // toRaw alone is shallow: raw records can still contain explicitly nested proxies.
    const raw = toRaw(input);
    if (seen.has(raw)) return seen.get(raw);

    if (raw instanceof Map) {
      const result = new Map<unknown, unknown>();
      seen.set(raw, result);
      for (const [key, entry] of raw) result.set(unwrap(key), unwrap(entry));
      return result;
    }
    if (raw instanceof Set) {
      const result = new Set<unknown>();
      seen.set(raw, result);
      for (const entry of raw) result.add(unwrap(entry));
      return result;
    }
    if (
      Array.isArray(raw) ||
      Object.prototype.toString.call(raw) === "[object Object]"
    ) {
      const result: Record<string, unknown> | unknown[] = Array.isArray(raw)
        ? new Array(raw.length)
        : {};
      seen.set(raw, result);
      for (const key of Object.keys(raw)) {
        Object.defineProperty(result, key, {
          value: unwrap((raw as Record<string, unknown>)[key]),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return result;
    }
    // Blob/File, Date, ArrayBuffer, typed arrays, RegExp, etc. are handled natively.
    // Unsupported values (functions, WeakMap, DOM nodes, etc.) must fail, not disappear.
    return raw;
  }

  return structuredClone(unwrap(value)) as T;
}
