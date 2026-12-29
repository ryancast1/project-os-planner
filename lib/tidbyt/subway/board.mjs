// Fixed-width numerals leave space for six route labels on a 64 x 32 sign.
const digits = [
  [6, 9, 9, 9, 9, 9, 6],
  [2, 6, 2, 2, 2, 2, 7],
  [6, 9, 1, 2, 4, 8, 15],
  [14, 1, 1, 6, 1, 1, 14],
  [2, 6, 10, 10, 15, 2, 2],
  [15, 8, 8, 14, 1, 1, 14],
  [6, 8, 8, 14, 9, 9, 6],
  [15, 1, 1, 2, 4, 4, 4],
  [6, 9, 9, 6, 9, 9, 6],
  [6, 9, 9, 7, 1, 1, 6],
];
const lines = {
  Q: [14, 17, 17, 17, 21, 14, 1],
  N: [17, 25, 25, 21, 19, 19, 17],
  W: [17, 17, 17, 21, 21, 21, 10],
  R: [30, 17, 17, 30, 20, 18, 17],
};
const header = {
  7: [7, 1, 2, 2, 2],
  2: [7, 1, 7, 4, 7],
  S: [7, 4, 7, 1, 7],
  T: [7, 2, 2, 2, 2],
  M: [17, 27, 21, 17, 17],
  I: [7, 2, 2, 2, 7],
  N: [9, 13, 11, 9, 9],
};
const arrow = [8, 28, 62, 127, 8, 8, 8];
const white = 0xf6f8ff,
  gold = 0xffc526,
  cyan = 0x39dcec;
export function subwayFrame({ uptown, downtown }) {
  const frame = Buffer.alloc(6144);
  function pixel(x, y, color) {
    frame.writeUIntBE(color, (64 * y + x) * 3, 3);
  }
  function glyph(x, y, bits, width, color) {
    bits.forEach((row, dy) => {
      for (let dx = 0; dx < width; dx++)
        if (row & (1 << (width - 1 - dx))) pixel(x + dx, y + dy, color);
    });
  }
  for (const [x, ch] of [
    [1, 7],
    [5, 2],
    [11, "S"],
    [15, "T"],
  ])
    glyph(x, 1, header[ch], 3, white);
  for (let x = 21; x < 46; x++) pixel(x, 3, gold);
  glyph(49, 1, header.M, 5, 0xb2c3da);
  glyph(55, 1, header.I, 3, 0xb2c3da);
  glyph(59, 1, header.N, 4, 0xb2c3da);

  function draw(trains, y, up) {
    glyph(0, y, up ? arrow : arrow.toReversed(), 7, up ? cyan : 0xff7956);
    for (let i = 0; i < 3; i++) {
      const x = 9 + 19 * i;
      const train = trains[i];
      if (!train) {
        glyph(x + 5, y + 3, [31], 5, 0x506077);
        continue;
      }
      const { route, minutes } = train;
      const color = minutes === 0 ? 0x69ffc2 : white;
      const single = minutes > 0 && minutes < 10;
      glyph(x + (single ? 2 : 0), y, lines[route], 5, gold);
      if (!minutes) glyph(x + 7, y, [0, 1, 2, 4, 2, 1, 0], 3, color);
      if (minutes >= 10)
        glyph(x + 7, y, digits[Math.floor(minutes / 10)], 4, color);
      glyph(
        x + (single ? 9 : 12),
        y,
        digits[minutes === 0 ? 1 : minutes % 10],
        4,
        color,
      );
    }
  }
  draw(uptown, 10, true);
  draw(downtown, 23, false);
  for (let x = 0; x < 64; x++) pixel(x, 19, 0x1b293a);
  return frame;
}
