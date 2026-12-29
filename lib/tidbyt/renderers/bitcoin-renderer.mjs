import { big, small } from "./fonts.mjs";

export function renderBitcoin({ price, prices, direction }) {
  const ink =
    direction > 0
      ? [74, 244, 127]
      : direction < 0
        ? [255, 82, 83]
        : [173, 173, 173];
  const fill = ink.map((channel) => Math.round(channel * 0.16));
  const pixels = new Uint8Array(64 * 32 * 3);
  const put = (x, y, color) => pixels.set(color, 3 * (64 * y + x));
  const symbol = {
    "₿": "001010/111110/010001/010001/011110/010001/010001/111110/001010",
  };
  const punctuation = { ",": "0/0/0/0/0/1/1" };
  function write(value, font, x, y, alignRight = false) {
    const glyphs = [...value].map((c) => font[c].split("/"));
    if (alignRight) x -= glyphs.reduce((w, g) => w + g[0].length + 1, -1);
    for (const g of glyphs) {
      g.forEach((row, j) =>
        [...row].forEach((p, i) => {
          if (p === "1") put(x + i, y + j, ink);
        }),
      );
      x += g[0].length + 1;
    }
  }
  const signs = {
    ...small,
    "+": "000/010/111/010/000",
    "-": "000/000/111/000/000",
    "%": "10001/00010/00100/01000/10001",
  };
  const amount = Math.round(price).toLocaleString("en-US");
  const pct = (100 * (price - prices[0])) / prices[0];
  const change =
    (pct > 0 ? "+" : pct < 0 ? "-" : "") + Math.abs(pct).toFixed(2) + "%";
  const width = (s, f) =>
    [...s].reduce((w, c) => w + f[c].indexOf("/") + 1, -1);
  const gap = 64 - width(change, signs) - 8;
  const large = { ...big, ...punctuation };
  const compact = { ...small, ",": "0/0/0/1/1" };
  const font = width(amount, large) + 2 <= gap ? large : compact;
  const x = gap >= width(amount, font) + 2 ? 8 : 0;
  if (x) write("₿", symbol, 0, 0);
  write(amount, font, x, font === large ? 1 : 2);
  write(change, signs, 64, 2, true);

  const min = Math.min(...prices),
    max = Math.max(...prices);
  let previous;
  prices.forEach((value, x) => {
    const y =
      min === max ? 21 : 30 - Math.round((19 * (value - min)) / (max - min));
    for (let row = y + 1; row < 32; row++) put(x, row, fill);
    if (previous !== undefined && Math.abs(previous - y) > 1) {
      const step = Math.sign(y - previous);
      for (let row = previous + step; row !== y; row += step) put(x, row, ink);
    }
    put(x, y, ink);
    previous = y;
  });
  return pixels;
}
