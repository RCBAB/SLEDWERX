/**
 * Paint fill for Free Draw: fills the area of similar colour around (x, y) in
 * an RGBA image, in place. Transparent pixels (nothing drawn yet) count as one
 * colour, so tapping an empty area fills it up to the lines around it.
 *
 * The filled area is then grown by one pixel, so the soft (anti-aliased)
 * edges of lines don't leave a thin gap between a line and its fill.
 */
export function floodFill(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  fill: [number, number, number, number],
  tolerance = 48,
): boolean {
  x = Math.floor(x);
  y = Math.floor(y);
  if (x < 0 || y < 0 || x >= width || y >= height) return false;
  const start = (y * width + x) * 4;
  const target = [data[start], data[start + 1], data[start + 2], data[start + 3]];
  if (target[0] === fill[0] && target[1] === fill[1] && target[2] === fill[2] && target[3] === fill[3]) return false;

  const similar = (i: number) => {
    // All transparent pixels are alike, whatever colour values they hold.
    if (target[3] === 0) return data[i + 3] <= tolerance;
    return (
      Math.abs(data[i] - target[0]) <= tolerance &&
      Math.abs(data[i + 1] - target[1]) <= tolerance &&
      Math.abs(data[i + 2] - target[2]) <= tolerance &&
      Math.abs(data[i + 3] - target[3]) <= tolerance
    );
  };

  const filled = new Uint8Array(width * height);
  const stack: number[] = [x, y];
  while (stack.length) {
    const sy = stack.pop()!;
    let sx = stack.pop()!;
    // Scanline: go left to the edge, then fill rightwards.
    while (sx > 0 && !filled[sy * width + sx - 1] && similar((sy * width + sx - 1) * 4)) sx--;
    let above = false;
    let below = false;
    for (; sx < width; sx++) {
      const p = sy * width + sx;
      if (filled[p] || !similar(p * 4)) break;
      filled[p] = 1;
      if (sy > 0) {
        const up = p - width;
        const ok = !filled[up] && similar(up * 4);
        if (ok && !above) stack.push(sx, sy - 1);
        above = ok;
      }
      if (sy < height - 1) {
        const down = p + width;
        const ok = !filled[down] && similar(down * 4);
        if (ok && !below) stack.push(sx, sy + 1);
        below = ok;
      }
    }
  }

  const paint = (p: number) => {
    const i = p * 4;
    data[i] = fill[0];
    data[i + 1] = fill[1];
    data[i + 2] = fill[2];
    data[i + 3] = fill[3];
  };
  for (let p = 0; p < filled.length; p++) {
    if (!filled[p]) continue;
    paint(p);
    const px = p % width;
    // Grow by one pixel into the edges of neighbouring lines.
    if (px > 0 && !filled[p - 1]) paint(p - 1);
    if (px < width - 1 && !filled[p + 1]) paint(p + 1);
    if (p >= width && !filled[p - width]) paint(p - width);
    if (p + width < filled.length && !filled[p + width]) paint(p + width);
  }
  return true;
}

/** "#rrggbb" to [r, g, b, 255]; anything else is black. */
export function hexToRgba(hex: string): [number, number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0, 0, 0, 255];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
}
