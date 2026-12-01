import type { CSSProperties } from "react";

/**
 * Snowmobile photo framing (development plan item 5, Migrations 16 and 17):
 * how a photo sits in its cards. Display only: the uploaded file is never
 * changed.
 *
 * Custom (stored as "fill"): the photo first covers the card (1.0x, the
 * original look), then the zoom (0.25-3) scales it, uniformly, around the
 * focal point (x, y in % of the photo, like CSS object-position). At 1.0x and
 * above the photo always covers the card. Below 1.0x the card's own dark
 * background shows around it; because the focal point stays within 0-100 %,
 * a photo smaller than the card stays entirely within it (it can be moved
 * anywhere inside the card, but never out of view).
 * Fit shows the whole photo on the card's background.
 */
export type PhotoFit = "fill" | "fit";
export type PhotoFraming = { fit: PhotoFit; x: number; y: number; zoom: number };

export const MIN_ZOOM = 0.25;
/** The original look: the photo exactly covers the card. */
export const COVER_ZOOM = 1;
export const MAX_ZOOM = 3;
export const ZOOM_STEP = 0.1;
/** The original look: centred Custom at 1.0x (every unadjusted photo; Reset). */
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

/**
 * The CSS for the photo's <img>, which absolutely fills its card (an element
 * whose size is a CSS size container, for the zoomed-out case).
 *
 * At 1.0x and above: object-fit cover around the focal point, scaled around
 * that same point (the original look at 1.0x, exactly as before Migration 17).
 * Below 1.0x the photo must not be cropped to the card, so the image is sized
 * instead: the cover size (from the photo's aspect ratio, width / height)
 * times the zoom, placed so the focal point works the same way (left edge at
 * x % of the space left over). Both draw the photo at the same place for the
 * same framing; neither ever stretches it. Until the aspect ratio is known
 * (the photo hasn't loaded) a zoomed-out photo isn't shown.
 */
export function framingStyle(f: PhotoFraming, aspect?: number): CSSProperties {
  const c = clampFraming(f);
  if (c.fit === "fit") return { objectFit: "contain", objectPosition: "50% 50%" };
  const position = `${c.x}% ${c.y}%`;
  if (c.zoom >= COVER_ZOOM) {
    return {
      objectFit: "cover",
      objectPosition: position,
      ...(c.zoom !== COVER_ZOOM ? { transform: `scale(${c.zoom})`, transformOrigin: position } : {}),
    };
  }
  if (!aspect || !Number.isFinite(aspect)) return { objectFit: "cover", objectPosition: position, visibility: "hidden" };
  return {
    objectFit: "cover",
    objectPosition: position,
    width: `calc(max(100cqw, 100cqh * ${aspect}) * ${c.zoom})`,
    height: `calc(max(100cqh, 100cqw / ${aspect}) * ${c.zoom})`,
    maxWidth: "none",
    left: `${c.x}%`,
    top: `${c.y}%`,
    transform: `translate(-${c.x}%, -${c.y}%)`,
  };
}

/**
 * Drag in Custom: the new focal point after the photo was dragged by (dx, dy)
 * pixels in a card of the given size, so the photo follows the finger or
 * mouse. Where the photo is larger than the card it moves until its edge
 * reaches the card's edge (no empty space); where it is smaller (below 1.0x)
 * it moves until it reaches the card's edge (never out of view). In a
 * direction where it exactly fits, it doesn't move.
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

/**
 * The slider's position for 1.0x (0-1 along the track), so the original look
 * can be marked on it.
 */
export const COVER_ZOOM_POSITION = (COVER_ZOOM - MIN_ZOOM) / (MAX_ZOOM - MIN_ZOOM);

/** Slider zoom: snaps to 1.0x when within a small distance of it, so the original look is easy to return to. */
export function sliderZoom(value: number): number {
  return Math.abs(value - COVER_ZOOM) < 0.04 ? COVER_ZOOM : value;
}

/**
 * The message for a framing save the database refused with a check violation
 * (23514): only the no-photo rule means "add a photo"; any other check means
 * the framing itself was out of range.
 */
export function framingSaveErrorMessage(error: { message?: string | null }): string {
  return (error.message ?? "").includes("sleds_photo_framing_needs_photo")
    ? "Add a photo before adjusting it."
    : "That photo position or zoom isn't allowed. Reset it and try again.";
}
