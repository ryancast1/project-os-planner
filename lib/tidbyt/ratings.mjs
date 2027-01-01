import { movieFonts } from "./renderers/movie-fonts.mjs";

// Tonight's private placement doubles as storage. Its name travels with the
// existing revision-checked save, owner preview and device cache key.
export function scores(name) {
  const match = /^Ratings · R: (-?\d{1,3}) S: (-?\d{1,3})$/.exec(name);
  if (!match) return [0, 0];
  return match
    .slice(1)
    .map(Number)
    .map((n) => Math.min(100, Math.max(-100, n)));
}

export function ratingsFrame(name) {
  const frame = new Uint8Array(64 * 32 * 3);
  const dot = (x, y, rgb) => frame.set(rgb, (64 * y + x) * 3);
  for (let x = 2; x <= 61; x++) {
    for (const y of [15, 16]) dot(x, y, [47, 56, 70]);
  }
  for (const x of [2, 31, 32, 61])
    for (const y of [14, 15, 16, 17]) dot(x, y, [117, 126, 143]);

  scores(name).forEach((score, i) => {
    const color = i ? [255, 157, 61] : [64, 215, 254];
    const chars = [...((i ? "S:" : "R:") + " " + score)].map(
      (ch) => movieFonts[7][ch],
    );
    const width = chars.reduce((sum, g) => sum + g.width + 1, -1);
    let left = Math.floor((64 - width) / 2);
    for (const g of chars) {
      g.bits.forEach((bits, y) => {
        for (let x = 0; x < g.width; x++)
          if (bits & (1 << (g.width - x - 1)))
            dot(left + x, (i ? 24 : 1) + y, color);
      });
      left += g.width + 1;
    }
    const center = Math.round(2 + ((score + 100) * 59) / 200);
    for (let j = 0; j < 3; j++)
      for (let x = -j; x <= j; x++) dot(center + x, i ? 18 + j : 13 - j, color);
    dot(center, i ? 17 : 14, color);
  });
  return frame;
}
