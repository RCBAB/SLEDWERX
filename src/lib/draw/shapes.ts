/** Shapes and stamps for Free Draw, drawn with plain canvas paths (no images or fonts). */

export type ShapeKind = "line" | "circle" | "square" | "triangle";
export type StampKind = "star" | "heart" | "smiley" | "snowflake";

type Ctx = CanvasRenderingContext2D;

/** A shape dragged from (x0, y0) to (x1, y1), outlined with the current stroke style. */
export function drawShape(ctx: Ctx, kind: ShapeKind, x0: number, y0: number, x1: number, y1: number) {
  ctx.beginPath();
  if (kind === "line") {
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
  } else {
    // Circles and squares stay round and square: the larger of the two drag distances.
    const side = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    const sx = x1 >= x0 ? 1 : -1;
    const sy = y1 >= y0 ? 1 : -1;
    if (kind === "circle") {
      ctx.arc(x0 + (sx * side) / 2, y0 + (sy * side) / 2, side / 2, 0, Math.PI * 2);
    } else if (kind === "square") {
      ctx.rect(Math.min(x0, x0 + sx * side), Math.min(y0, y0 + sy * side), side, side);
    } else {
      // Triangle: point at the top of the dragged box, base along the bottom.
      const left = Math.min(x0, x1);
      const right = Math.max(x0, x1);
      const top = Math.min(y0, y1);
      const bottom = Math.max(y0, y1);
      ctx.moveTo((left + right) / 2, top);
      ctx.lineTo(right, bottom);
      ctx.lineTo(left, bottom);
      ctx.closePath();
    }
  }
  ctx.stroke();
}

/** Black or white, whichever reads better on the colour. */
function contrastOn(hex: string) {
  const n = parseInt(hex.replace("#", ""), 16);
  const lum = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum > 140 ? "#111111" : "#ffffff";
}

/** A stamp of the given size (its width), centred on (x, y). */
export function drawStamp(ctx: Ctx, kind: StampKind, x: number, y: number, size: number, color: string) {
  const r = size / 2;
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  if (kind === "star") {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const radius = i % 2 === 0 ? r : r * 0.45;
      const angle = -Math.PI / 2 + (i * Math.PI) / 5;
      ctx.lineTo(x + radius * Math.cos(angle), y + radius * Math.sin(angle));
    }
    ctx.closePath();
    ctx.fill();
  } else if (kind === "heart") {
    const top = y - r * 0.45;
    ctx.beginPath();
    ctx.moveTo(x, y + r * 0.9);
    ctx.bezierCurveTo(x - r * 1.3, y + r * 0.05, x - r * 0.75, top - r * 0.75, x, top);
    ctx.bezierCurveTo(x + r * 0.75, top - r * 0.75, x + r * 1.3, y + r * 0.05, x, y + r * 0.9);
    ctx.closePath();
    ctx.fill();
  } else if (kind === "smiley") {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    const face = contrastOn(color);
    ctx.fillStyle = face;
    ctx.strokeStyle = face;
    ctx.beginPath();
    ctx.arc(x - r * 0.35, y - r * 0.25, r * 0.12, 0, Math.PI * 2);
    ctx.arc(x + r * 0.35, y - r * 0.25, r * 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = Math.max(2, r * 0.1);
    ctx.beginPath();
    ctx.arc(x, y + r * 0.05, r * 0.5, Math.PI * 0.15, Math.PI * 0.85);
    ctx.stroke();
  } else {
    ctx.lineWidth = Math.max(2, r * 0.12);
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 2;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      ctx.moveTo(x, y);
      ctx.lineTo(x + r * cos, y + r * sin);
      // Two small branches on each arm.
      const bx = x + r * 0.6 * cos;
      const by = y + r * 0.6 * sin;
      for (const turn of [Math.PI / 4, -Math.PI / 4]) {
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + r * 0.3 * Math.cos(a + turn), by + r * 0.3 * Math.sin(a + turn));
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}
