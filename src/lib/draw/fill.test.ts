import { describe, expect, it } from "vitest";

import { floodFill, hexToRgba } from "./fill";

/** A transparent w x h image with a vertical black line at column `line`. */
function image(w: number, h: number, line: number) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const i = (y * w + line) * 4;
    data[i + 3] = 255; // black, opaque
  }
  return data;
}

const at = (data: Uint8ClampedArray, w: number, x: number, y: number) => Array.from(data.slice((y * w + x) * 4, (y * w + x) * 4 + 4));

describe("floodFill", () => {
  it("fills the empty area up to the line, and its edge", () => {
    const w = 10;
    const data = image(w, 5, 5);
    expect(floodFill(data, w, 5, 1, 1, [255, 0, 0, 255])).toBe(true);
    expect(at(data, w, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(at(data, w, 4, 4)).toEqual([255, 0, 0, 255]);
    // The line's edge pixel is covered (no gap), the far side is untouched.
    expect(at(data, w, 5, 2)).toEqual([255, 0, 0, 255]);
    expect(at(data, w, 7, 2)).toEqual([0, 0, 0, 0]);
  });

  it("does nothing when the colour is already there or outside the image", () => {
    const w = 4;
    const data = image(w, 4, 1);
    floodFill(data, w, 4, 3, 3, [0, 255, 0, 255]);
    expect(floodFill(data, w, 4, 3, 3, [0, 255, 0, 255])).toBe(false);
    expect(floodFill(data, w, 4, -1, 0, [0, 0, 255, 255])).toBe(false);
    expect(floodFill(data, w, 4, 9, 0, [0, 0, 255, 255])).toBe(false);
  });

  it("recolours a filled shape", () => {
    const w = 6;
    const data = new Uint8ClampedArray(w * w * 4).fill(255); // all white
    expect(floodFill(data, w, w, 2, 2, [0, 0, 255, 255])).toBe(true);
    expect(at(data, w, 5, 5)).toEqual([0, 0, 255, 255]);
  });
});

describe("hexToRgba", () => {
  it("reads #rrggbb", () => {
    expect(hexToRgba("#ff8000")).toEqual([255, 128, 0, 255]);
    expect(hexToRgba("nope")).toEqual([0, 0, 0, 255]);
  });
});
