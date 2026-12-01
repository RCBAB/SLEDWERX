import type { CSSProperties } from "react";

/**
 * Snowmobile photo framing (development plan item 5, Migration 16): how a
 * photo sits in its cards. Display only: the uploaded file is never changed.
 *
 * Fill covers the card: the focal point (x, y in % of the photo) works like
 * CSS object-position, and the zoom (1-3) is a scale anchored at that same
 * point. A scale of at least 1 around a point inside the card can never
 * uncover its edges, so Fill never shows empty space, in any card shape.
 * Fit shows the whole photo on the card's background.
 */
export type PhotoFit = "fill" | "fit";
export type PhotoFraming = { fit: PhotoFit; x: number; y: number; zoom: number };

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 3;
export const ZOOM_STEP = 0.1;
/** Today's look: centred Fill at 1x (every existing photo). */
export const DEFAULT_FRAMING: PhotoFraming = { fit: "fill", x: 50, y: 50, zoom: 1 };

/** The three card shapes a photo appears in. */
export const CARD_SHAPES = [
  { id: "cards", label: "My Snowmobiles", ratio: 16 / 10, className: "aspect-[16/10]" },
  { id: "board", label: "Garage Board", ratio: 16 / 7, className: "aspect-[16/7]" },
  { id: "wall", label: "Wall Display", ratio: 21 / 9, className: "aspect-[21/9]" },
] as const;

const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** A framing within the database's ranges (two decimals, as stored). */
export function clampFraming(f: PhotoFraming): PhotoFraming {
  return {
    fit: f.fit === "fit" ? "fit" : "fill",
    x: round2(clamp(Number.isFinite(f.x) ? f.x : 50, 0, 100)),
    y: round2(clamp(Number.isFinite(f.y) ? f.y : 50, 0, 100)),
    zoom: round2(clamp(Number.isFinite(f.zoom) ? f.zoom : 1, MIN_ZOOM, MAX_ZOOM)),
  };
}

export function sameFraming(a: PhotoFraming, b: PhotoFraming): boolean {
  const ca = clampFraming(a);
  const cb = clampFraming(b);
  return ca.fit === cb.fit && ca.x === cb.x && ca.y === cb.y && ca.zoom === cb.zoom;
}

export function isDefaultFraming(f: PhotoFraming): boolean {
  return sameFraming(f, DEFAULT_FRAMING);
}

/** From a sleds row (numeric columns may arrive as numbers or strings); missing columns mean the default. */
export function framingFromRow(row: {
  photo_fit?: string | null;
  photo_focus_x?: number | string | null;
  photo_focus_y?: number | string | null;
  photo_zoom?: number | string | null;
}): PhotoFraming {
  return clampFraming({
    fit: row.photo_fit === "fit" ? "fit" : "fill",
    x: row.photo_focus_x == null ? 50 : Number(row.photo_focus_x),
    y: row.photo_focus_y == null ? 50 : Number(row.photo_focus_y),
    zoom: row.photo_zoom == null ? 1 : Number(row.photo_zoom),
  });
}

/** The CSS for the photo's <img> (absolutely filling its card). */
export function framingStyle(f: PhotoFraming): CSSProperties {
  const c = clampFraming(f);
  if (c.fit === "fit") return { objectFit: "contain", objectPosition: "50% 50%" };
  const position = `${c.x}% ${c.y}%`;
  return {
    objectFit: "cover",
    objectPosition: position,
    ...(c.zoom !== 1 ? { transform: `scale(${c.zoom})`, transformOrigin: position } : {}),
  };
}

/**
 * Drag in Fill: the new focal point after the photo was dragged by (dx, dy)
 * pixels in a card of the given size, so the photo follows the finger or
 * mouse. In a direction where the photo has nothing left to show, it doesn't
 * move (and it never goes past its edge: the focal point stays within 0-100 %).
 */
export function panFraming(
  f: PhotoFraming,
  dx: number,
  dy: number,
  box: { width: number; height: number },
  natural: { width: number; height: number },
): PhotoFraming {
  if (f.fit === "fit" || !box.width || !box.height || !natural.width || !natural.height) return f;
  const cover = Math.max(box.width / natural.width, box.height / natural.height);
  // How far the photo moves on screen for a change of the focal point from 0 to 100 %.
  const spanX = box.width - f.zoom * natural.width * cover;
  const spanY = box.height - f.zoom * natural.height * cover;
  return clampFraming({
    ...f,
    x: Math.abs(spanX) < 0.5 ? f.x : f.x + (dx / spanX) * 100,
    y: Math.abs(spanY) < 0.5 ? f.y : f.y + (dy / spanY) * 100,
  });
}

export function zoomFraming(f: PhotoFraming, zoom: number): PhotoFraming {
  return clampFraming({ ...f, zoom });
}
