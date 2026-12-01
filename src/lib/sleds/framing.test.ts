import { describe, expect, it } from "vitest";

import {
  CARD_SHAPES,
  DEFAULT_FRAMING,
  clampFraming,
  framingFromRow,
  framingStyle,
  isDefaultFraming,
  panFraming,
  sameFraming,
  zoomFraming,
  type PhotoFraming,
} from "./framing";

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

describe("snowmobile photo framing (Migration 16)", () => {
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
    expect(clampFraming({ fit: "fill", x: 33.3333, y: 66.6666, zoom: 0.2 })).toEqual({ fit: "fill", x: 33.33, y: 66.67, zoom: 1 });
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

  it("Fill never shows empty space, in all three card shapes, however far it is dragged or zoomed", () => {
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

  it("zooms between 1x and 3x", () => {
    expect(zoomFraming(DEFAULT_FRAMING, 2.345).zoom).toBe(2.35);
    expect(zoomFraming(DEFAULT_FRAMING, 0.5).zoom).toBe(1);
    expect(zoomFraming(DEFAULT_FRAMING, 7).zoom).toBe(3);
  });

  it("previews the three card shapes", () => {
    expect(CARD_SHAPES.map((s) => `${s.label} ${s.className}`)).toEqual([
      "My Snowmobiles aspect-[16/10]",
      "Garage Board aspect-[16/7]",
      "Wall Display aspect-[21/9]",
    ]);
  });
});
