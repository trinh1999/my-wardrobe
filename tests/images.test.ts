import { describe, it, expect } from "vitest";
import {
  validateImage,
  fitDimensions,
  dominantColor,
  MAX_IMAGE_BYTES,
} from "../src/services/images";
describe("image processing helpers", () => {
  it("scales within 1200px preserving aspect ratio without upscaling", () => {
    expect(fitDimensions(2400, 1600)).toEqual({ width: 1200, height: 800 });
    expect(fitDimensions(400, 800)).toEqual({ width: 400, height: 800 });
    expect(fitDimensions(800, 2400)).toEqual({ width: 400, height: 1200 });
    expect(() => fitDimensions(0, 10)).toThrow();
  });
  it("rejects empty, non-image, oversized and SVG files", () => {
    expect(() => validateImage(new Blob([]))).toThrow();
    expect(() =>
      validateImage(new Blob(["text"], { type: "text/plain" })),
    ).toThrow();
    expect(() =>
      validateImage(new Blob(["<svg/>"], { type: "image/svg+xml" })),
    ).toThrow();
    expect(() =>
      validateImage(
        new Blob([new Uint8Array(MAX_IMAGE_BYTES + 1)], { type: "image/png" }),
      ),
    ).toThrow();
    expect(() =>
      validateImage(new Blob(["data"], { type: "image/webp" })),
    ).not.toThrow();
  });
  it("finds dominant fabric color ignoring white and transparent backgrounds", () => {
    expect(
      dominantColor(
        new Uint8ClampedArray([
          255, 255, 255, 255, 128, 64, 32, 255, 128, 64, 32, 255, 0, 0, 0, 0,
        ]),
      ),
    ).toBe("#804020");
    expect(dominantColor(new Uint8ClampedArray([255, 255, 255, 255]))).toBe(
      "#f5f5f0",
    );
  });
});
