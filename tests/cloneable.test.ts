import { describe, it, expect } from "vitest";
import { reactive, readonly, ref, toRaw, isProxy } from "vue";
import { toPlainData } from "../src/services/cloneable";
import { friendlyError } from "../src/services/database";

describe("IndexedDB structured-clone boundary", () => {
  it("unwraps reactive and readonly records, including explicitly embedded nested proxies", () => {
    const nested = reactive({
      labels: reactive(["Tối giản"]),
      metadata: readonly({ active: true }),
    });
    const state = ref({ nested, items: [nested] });
    expect(isProxy(state.value.nested)).toBe(true);
    expect(() => structuredClone(toRaw(state.value))).toThrow();
    const result = toPlainData(state.value);
    expect(isProxy(result)).toBe(false);
    expect(isProxy(result.nested)).toBe(false);
    expect(result.nested.labels).toEqual(["Tối giản"]);
    expect(result.nested).toBe(result.items[0]);
    result.nested.labels.push("Casual");
    expect(nested.labels).toEqual(["Tối giản"]);
  });
  it("preserves Blob bytes, Date, undefined, buffers, typed views and RegExp", async () => {
    const buffer = new Uint8Array([1, 2, 3]).buffer;
    const input = reactive({
      image: new Blob(["ảnh"], { type: "image/webp" }),
      date: new Date("2026-12-11T00:00:00Z"),
      optional: undefined,
      buffer,
      view: new Uint8Array(buffer),
      pattern: /wardrobe/gi,
    });
    const result = toPlainData(input);
    expect(result.image).toBeInstanceOf(Blob);
    expect(result.image.type).toBe("image/webp");
    expect(await result.image.text()).toBe("ảnh");
    expect(result.date).toBeInstanceOf(Date);
    expect(result.date.getTime()).toBe(input.date.getTime());
    expect("optional" in result).toBe(true);
    expect(result.optional).toBeUndefined();
    expect(result.buffer).toBeInstanceOf(ArrayBuffer);
    expect([...result.view]).toEqual([1, 2, 3]);
    expect(result.view.buffer).toBe(result.buffer);
    expect(result.pattern).toBeInstanceOf(RegExp);
    expect(result.pattern.flags).toBe("gi");
  });
  it("preserves cycles, aliasing, Map/Set contents and sparse arrays", () => {
    const nested = reactive({ name: "Món đồ" });
    const raw: {
      nested: typeof nested;
      map: Map<unknown, unknown>;
      set: Set<unknown>;
      self?: unknown;
      sparse: unknown[];
    } = {
      nested,
      map: new Map([[nested, nested]]),
      set: new Set([nested]),
      sparse: new Array(3),
    };
    raw.self = raw;
    raw.sparse[2] = nested;
    const result = toPlainData(reactive(raw));
    expect(result.self).toBe(result);
    expect(result.map.get(result.nested)).toBe(result.nested);
    expect(result.set.has(result.nested)).toBe(true);
    expect(result.sparse.length).toBe(3);
    expect(0 in result.sparse).toBe(false);
    expect(result.sparse[2]).toBe(result.nested);
  });
  it("rejects uncloneable values instead of silently losing them and translates the error", () => {
    for (const unsupported of [() => {}, new WeakMap()]) {
      try {
        toPlainData({ nested: { unsupported } });
        throw new Error("Expected DataCloneError");
      } catch (error) {
        expect((error as Error).name).toBe("DataCloneError");
        expect(friendlyError(error)).toContain("Không thể lưu dữ liệu");
        expect(friendlyError(error)).not.toContain("could not be cloned");
      }
    }
  });
});
