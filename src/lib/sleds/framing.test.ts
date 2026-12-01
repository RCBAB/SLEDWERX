import { describe, expect, it } from "vitest";

import {
  CARD_SHAPES,
  COVER_ZOOM_POSITION,
  DEFAULT_FRAMING,
  clampFraming,
  framingSaveErrorMessage,
  framingFromRow,
  framingStyle,
  isDefaultFraming,
  panFraming,
  sameFraming,
  sliderZoom,
  zoomFraming,
  type PhotoFraming,
} from "./framing";

/**
 * In each direction the photo is either within the card (smaller than it) or
 * covers it (larger): never partly out of view with a gap on the other side.
 */
function expectInViewEachWay(r: { left: number; top: number; right: number; bottom: number }, box: { width: number; height: number }) {
  for (const [lo, hi, size] of [
    [r.left, r.right, box.width],
    [r.top, r.bottom, box.height],
  ]) {
    if (hi - lo <= size + 0.001) {
      expect(lo).toBeGreaterThanOrEqual(-0.001);
      expect(hi).toBeLessThanOrEqual(size + 0.001);
    } else {
      expect(lo).toBeLessThanOrEqual(0.001);
      expect(hi).toBeGreaterThanOrEqual(size - 0.001);
    }
  }
}

/**
 * Where the photo ends up in a card, as the browser draws it: object-fit
 * cover with object-position x% y%, then scale(zoom) around the same point.
 */
function drawnRect(f: PhotoFraming, box: { width: number; height: number }, natural: { width: number; height: number }) {
  const cover = Math.max(box.width / natural.width, box.height / natural.height);
  const w = natural.width * cover;
  const h = natural.height * cover;
  const left = (box.width - w) * (f.x / 100);
  const top = (box.height - h) * (f.y / 100);
  const ox = box.width * (f.x / 100);
  const oy = box.height * (f.y / 100);
  return {
    left: ox + f.zoom * (left - ox),
    top: oy + f.zoom * (top - oy),
    right: ox + f.zoom * (left + w - ox),
    bottom: oy + f.zoom * (top + h - oy),
  };
}

const PHOTOS = [
  { width: 1600, height: 1200 }, // 4:3
  { width: 1600, height: 900 }, // 16:9
  { width: 900, height: 1600 }, // portrait
  { width: 1600, height: 400 }, // panorama
  { width: 1000, height: 1000 }, // square
];

describe("snowmobile photo framing (Migrations 16 and 17)", () => {
  it("defaults to today's look and reads a stored row", () => {
    expect(DEFAULT_FRAMING).toEqual({ fit: "fill", x: 50, y: 50, zoom: 1 });
    expect(framingFromRow({})).toEqual(DEFAULT_FRAMING);
    expect(framingFromRow({ photo_fit: "fit", photo_focus_x: "25.5", photo_focus_y: 70, photo_zoom: "1.75" })).toEqual({
      fit: "fit",
      x: 25.5,
      y: 70,
      zoom: 1.75,
    });
    expect(isDefaultFraming(framingFromRow({ photo_fit: "fill", photo_focus_x: 50, photo_focus_y: 50, photo_zoom: 1 }))).toBe(true);
  });

  it("keeps every value within the stored ranges (two decimals)", () => {
    expect(clampFraming({ fit: "fill", x: -5, y: 140, zoom: 9 })).toEqual({ fit: "fill", x: 0, y: 100, zoom: 3 });
    expect(clampFraming({ fit: "fill", x: 33.3333, y: 66.6666, zoom: 0.2 })).toEqual({ fit: "fill", x: 33.33, y: 66.67, zoom: 0.25 });
    expect(clampFraming({ fit: "stretch" as "fill", x: Number.NaN, y: 50, zoom: 1 })).toEqual(DEFAULT_FRAMING);
    expect(sameFraming({ fit: "fill", x: 50.001, y: 50, zoom: 1 }, DEFAULT_FRAMING)).toBe(true);
  });

  it("draws an unadjusted photo exactly as before (centred cover, no scale)", () => {
    expect(framingStyle(DEFAULT_FRAMING)).toEqual({ objectFit: "cover", objectPosition: "50% 50%" });
    expect(framingStyle({ fit: "fill", x: 20, y: 80, zoom: 2 })).toEqual({
      objectFit: "cover",
      objectPosition: "20% 80%",
      transform: "scale(2)",
      transformOrigin: "20% 80%",
    });
  });

  it("Fit shows the whole photo, whatever the focal point and zoom", () => {
    expect(framingStyle({ fit: "fit", x: 10, y: 90, zoom: 3 })).toEqual({ objectFit: "contain", objectPosition: "50% 50%" });
  });

  it("at 1.0x and above, Custom never shows empty space, in all three card shapes, however far it is dragged or zoomed", () => {
    for (const shape of CARD_SHAPES) {
      const box = { width: 1000, height: 1000 / shape.ratio };
      for (const photo of PHOTOS) {
        for (const x of [0, 13, 50, 87, 100])
          for (const y of [0, 40, 100])
            for (const zoom of [1, 1.37, 2, 3]) {
              const r = drawnRect({ fit: "fill", x, y, zoom }, box, photo);
              expect(r.left).toBeLessThanOrEqual(0.001);
              expect(r.top).toBeLessThanOrEqual(0.001);
              expect(r.right).toBeGreaterThanOrEqual(box.width - 0.001);
              expect(r.bottom).toBeGreaterThanOrEqual(box.height - 0.001);
            }
        // Dragging far past the edge stops at the edge (still covered).
        let f: PhotoFraming = { fit: "fill", x: 50, y: 50, zoom: 1.5 };
        for (let n = 0; n < 50; n++) f = panFraming(f, 400, -400, box, photo);
        const r = drawnRect(f, box, photo);
        expect(r.left).toBeLessThanOrEqual(0.001);
        expect(r.bottom).toBeGreaterThanOrEqual(box.height - 0.001);
      }
    }
  });

  it("the photo follows the finger or mouse when dragged", () => {
    const box = { width: 800, height: 500 };
    const photo = { width: 1600, height: 900 };
    const start: PhotoFraming = { fit: "fill", x: 50, y: 50, zoom: 2 };
    const before = drawnRect(start, box, photo);
    const after = drawnRect(panFraming(start, 40, 25, box, photo), box, photo);
    expect(after.left - before.left).toBeCloseTo(40, 0);
    expect(after.top - before.top).toBeCloseTo(25, 0);
  });

  it("doesn't move where the photo has nothing more to show, and Fit doesn't pan", () => {
    const box = { width: 1600, height: 1000 };
    const photo = { width: 1600, height: 1000 }; // exactly the card's shape at 1x
    expect(panFraming(DEFAULT_FRAMING, 100, 100, box, photo)).toEqual(DEFAULT_FRAMING);
    const fit: PhotoFraming = { fit: "fit", x: 50, y: 50, zoom: 1 };
    expect(panFraming(fit, 100, 100, box, photo)).toBe(fit);
  });

  it("zooms between 0.25x and 3x", () => {
    expect(zoomFraming(DEFAULT_FRAMING, 2.345).zoom).toBe(2.35);
    expect(zoomFraming(DEFAULT_FRAMING, 0.5).zoom).toBe(0.5);
    expect(zoomFraming(DEFAULT_FRAMING, 0.1).zoom).toBe(0.25);
    expect(zoomFraming(DEFAULT_FRAMING, 7).zoom).toBe(3);
  });

  it("below 1.0x the photo stays in view (within the card where smaller, covering it where larger), undistorted, in all three card shapes", () => {
    for (const shape of CARD_SHAPES) {
      const box = { width: 1000, height: 1000 / shape.ratio };
      for (const photo of PHOTOS)
        for (const zoom of [0.25, 0.5, 0.99])
          for (const x of [0, 13, 50, 100])
            for (const y of [0, 40, 100]) {
              const r = drawnRect({ fit: "fill", x, y, zoom }, box, photo);
              expectInViewEachWay(r, box);
              // Same shape as the photo (no stretching), and smaller than at 1.0x by exactly the zoom.
              expect((r.right - r.left) / (r.bottom - r.top)).toBeCloseTo(photo.width / photo.height, 6);
              const cover = drawnRect({ fit: "fill", x, y, zoom: 1 }, box, photo);
              expect(r.right - r.left).toBeCloseTo(zoom * (cover.right - cover.left), 6);
            }
    }
  });

  it("below 1.0x the CSS draws the photo exactly where the framing says (the same place as the 1.0x+ CSS would)", () => {
    // framingStyle's sizes: width = max(W, H * aspect) * zoom, left = x% of W minus x% of the width.
    const css = (f: PhotoFraming, box: { width: number; height: number }, photo: { width: number; height: number }) => {
      const aspect = photo.width / photo.height;
      const w = Math.max(box.width, box.height * aspect) * f.zoom;
      const h = Math.max(box.height, box.width / aspect) * f.zoom;
      const left = (f.x / 100) * box.width - (f.x / 100) * w;
      const top = (f.y / 100) * box.height - (f.y / 100) * h;
      return { left, top, right: left + w, bottom: top + h };
    };
    for (const shape of CARD_SHAPES)
      for (const photo of PHOTOS)
        for (const f of [
          { fit: "fill", x: 0, y: 100, zoom: 0.25 },
          { fit: "fill", x: 37, y: 62, zoom: 0.5 },
          { fit: "fill", x: 100, y: 0, zoom: 0.99 },
          { fit: "fill", x: 20, y: 80, zoom: 1.6 },
        ] as PhotoFraming[]) {
          const box = { width: 900, height: 900 / shape.ratio };
          const a = css(f, box, photo);
          const b = drawnRect(f, box, photo);
          for (const k of ["left", "top", "right", "bottom"] as const) expect(a[k]).toBeCloseTo(b[k], 6);
        }
  });

  it("below 1.0x the photo is sized, not cropped, and waits for its aspect ratio; 1.0x and above are unchanged", () => {
    expect(framingStyle({ fit: "fill", x: 30, y: 70, zoom: 0.5 })).toEqual({
      objectFit: "cover",
      objectPosition: "30% 70%",
      visibility: "hidden",
    });
    expect(framingStyle({ fit: "fill", x: 30, y: 70, zoom: 0.5 }, 1.5)).toEqual({
      objectFit: "cover",
      objectPosition: "30% 70%",
      width: "calc(max(100cqw, 100cqh * 1.5) * 0.5)",
      height: "calc(max(100cqh, 100cqw / 1.5) * 0.5)",
      maxWidth: "none",
      left: "30%",
      top: "70%",
      transform: "translate(-30%, -70%)",
    });
    expect(framingStyle(DEFAULT_FRAMING, 1.5)).toEqual({ objectFit: "cover", objectPosition: "50% 50%" });
    expect(framingStyle({ fit: "fit", x: 30, y: 70, zoom: 0.25 }, 1.5)).toEqual({ objectFit: "contain", objectPosition: "50% 50%" });
  });

  it("below 1.0x the photo follows the finger and moves to the card's edges, but never out of view", () => {
    const box = { width: 800, height: 500 };
    for (const photo of [
      { width: 1600, height: 900 },
      { width: 900, height: 1600 },
    ]) {
      const start: PhotoFraming = { fit: "fill", x: 50, y: 50, zoom: 0.5 };
      const before = drawnRect(start, box, photo);
      const moved = panFraming(start, 30, 20, box, photo);
      const after = drawnRect(moved, box, photo);
      expect(after.left - before.left).toBeCloseTo(30, 0);
      expect(after.top - before.top).toBeCloseTo(20, 0);
      // Far past every edge: it stops at the card's edge, still entirely in view.
      for (const [dx, dy] of [
        [5000, 5000],
        [-5000, -5000],
      ]) {
        const r = drawnRect(panFraming(start, dx, dy, box, photo), box, photo);
        expectInViewEachWay(r, box);
        // It went as far as it can: an edge of the photo is on the card's edge (the leading
        // edge when it is smaller than the card, the trailing edge when it covers it).
        const smaller = (lo: number, hi: number, size: number) => hi - lo <= size;
        const sx = smaller(r.left, r.right, box.width);
        const sy = smaller(r.top, r.bottom, box.height);
        expect(dx > 0 === sx ? box.width - r.right : r.left).toBeCloseTo(0, 3);
        expect(dy > 0 === sy ? box.height - r.bottom : r.top).toBeCloseTo(0, 3);
      }
    }
  });

  it("marks and snaps to 1.0x on the slider", () => {
    expect(COVER_ZOOM_POSITION).toBeCloseTo(0.75 / 2.75, 6);
    expect(sliderZoom(1.03)).toBe(1);
    expect(sliderZoom(0.97)).toBe(1);
    expect(sliderZoom(0.95)).toBe(0.95);
    expect(sliderZoom(0.25)).toBe(0.25);
  });

  it("explains a refused save correctly: no photo, or a framing out of range", () => {
    expect(
      framingSaveErrorMessage({ message: 'new row for relation "sleds" violates check constraint "sleds_photo_framing_needs_photo"' }),
    ).toBe("Add a photo before adjusting it.");
    expect(framingSaveErrorMessage({ message: 'new row for relation "sleds" violates check constraint "sleds_photo_zoom_check"' })).toBe(
      "That photo position or zoom isn't allowed. Reset it and try again.",
    );
    expect(framingSaveErrorMessage({})).toBe("That photo position or zoom isn't allowed. Reset it and try again.");
  });

  it("previews the three card shapes", () => {
    expect(CARD_SHAPES.map((s) => `${s.label} ${s.className}`)).toEqual([
      "My Snowmobiles aspect-[16/10]",
      "Garage Board aspect-[16/7]",
      "Wall Display aspect-[21/9]",
    ]);
  });
});
