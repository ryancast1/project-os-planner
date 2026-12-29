// Two 15-pixel panels on the Gen 1's 64 x 32 display.
const white = 0xffffff;
const amber = 0xffa500;
const yellow = 0xffce00;
const divider = 0x505050;

// Six rows per character, most significant bit on the left.
const letters = {
  D: [28, 18, 17, 17, 18, 28],
  O: [14, 17, 17, 17, 17, 14],
  W: [17, 17, 21, 21, 10, 10],
  N: [17, 25, 21, 21, 19, 17],
  T: [31, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16],
};
const digits = [
  [6, 9, 9, 9, 9, 6],
  [2, 6, 2, 2, 2, 7],
  [6, 9, 1, 6, 8, 15],
  [15, 2, 6, 1, 9, 6],
  [2, 6, 10, 15, 2, 2],
  [15, 8, 14, 1, 9, 6],
  [6, 8, 14, 9, 9, 6],
  [15, 1, 2, 4, 4, 4],
  [6, 9, 6, 9, 9, 6],
  [6, 9, 9, 7, 1, 6],
];

// Negative space inside the gold disk, one per arrival.
const badges = {
  Q: [62, 99, 99, 99, 107, 102, 63, 1],
  N: [99, 115, 115, 107, 103, 103, 99],
  R: [126, 99, 99, 126, 108, 102, 99],
  W: [65, 65, 73, 73, 85, 85, 34],
};

function page(label, trains) {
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
  function badge(y, route) {
    for (let dy = -5; dy <= 5; dy++)
      for (let dx = -5; dx <= 5; dx++) {
        const r = Math.hypot(dx, dy);
        if (r < 5.6)
          pixel(
            7 + dx,
            y + dy,
            r < 5 ? yellow : r < 5.35 ? 0xd3a900 : 0x493900,
          );
      }
    glyph(4, y - 3, badges[route], 7, 0);
  }
  function panel(top, train) {
    [...label].forEach((c, i) => glyph(15 + 6 * i, top, letters[c], 5, white));
    const y = top + 7;
    if (!train) {
      glyph(15, y + 3, [31], 5, amber);
      return;
    }
    badge(top + 6, train.route);
    let x = 15;
    for (const digit of String(train.minutes)) {
      glyph(x, y, digits[digit], 4, amber);
      x += 5;
    }
    x += 5;
    glyph(x, y, [0, 0, 26, 21, 21, 21], 5, amber);
    glyph(x + 6, y, [2, 0, 6, 2, 2, 7], 3, amber);
    glyph(x + 10, y, [0, 0, 14, 9, 9, 9], 4, amber);
  }
  panel(1, trains[0]);
  for (let x = 0; x < 64; x++) pixel(x, 15, divider);
  panel(17, trains[1]);
  return frame;
}

export function subwayFrames({ downtown, uptown }) {
  return [page("DOWNTOWN", downtown), page("UPTOWN", uptown)];
}
