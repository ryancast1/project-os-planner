import { small } from "./fonts.mjs";
const glyph = {
  ...small,
  A: "010/101/111/101/101",
  B: "110/101/110/101/110",
  C: "111/100/100/100/111",
  D: "110/101/101/101/110",
  E: "111/100/110/100/111",
  G: "111/100/101/101/111",
  H: "101/101/111/101/101",
  I: "111/010/010/010/111",
  J: "001/001/001/101/111",
  K: "101/101/110/101/101",
  L: "100/100/100/100/111",
  M: "10001/11011/10101/10001/10001",
  N: "1001/1101/1011/1001/1001",
  O: "111/101/101/101/111",
  Q: "111/101/101/111/001",
  R: "110/101/110/101/101",
  V: "101/101/101/101/010",
  W: "10001/10001/10101/10101/01010",
  Y: "101/101/010/010/010",
  Z: "111/001/010/100/111",
  "^": "010/101/000/000/000",
  "=": "000/111/000/111/000",
  "&": "010/101/010/101/011",
  " ": "00/00/00/00/00",
  S: "111/100/111/001/111",
  P: "110/101/110/100/100",
  X: "101/101/010/101/101",
  F: "111/100/110/100/100",
  U: "101/101/101/101/111",
  T: "111/010/010/010/010",
  "+": "000/010/111/010/000",
  "-": "000/000/111/000/000",
  "%": "10001/00010/00100/01000/10001",
};
const color = (r) =>
  r > 0 ? [74, 244, 127] : r < 0 ? [255, 82, 83] : [173, 173, 173];
const width = (s, font) =>
  [...s].reduce((n, ch) => n + font[ch].indexOf("/") + 1, -1);
export function unavailableMarket(title) {
  const pixels = new Uint8Array(64 * 32 * 3);
  for (const [text, y, color] of [
    [title, 7, [122, 183, 255]],
    ["NO DATA", 20, [173, 173, 173]],
  ]) {
    let x = Math.floor((64 - width(text, glyph)) / 2);
    for (const ch of text) {
      const rows = glyph[ch].split("/");
      rows.forEach((row, j) =>
        [...row].forEach((bit, i) => {
          if (bit === "1") pixels.set(color, 3 * ((y + j) * 64 + x + i));
        }),
      );
      x += rows[0].length + 1;
    }
  }
  return pixels;
}

export function marketHeader({ label, price, change, pointChange }) {
  const stock = Number.isFinite(pointChange);
  const value = stock ? pointChange : change;
  const amount = Math.abs(value).toFixed(2);
  const sign =
    stock && amount === "0.00" ? "" : value > 0 ? "+" : value < 0 ? "-" : "";
  const delta = sign + amount + (stock ? "" : "%");
  const right = 64 - width(delta, glyph);
  if (!stock) return { delta, right };
  const quote = price.toFixed(2);
  const titleWidth = width(label, glyph),
    quoteWidth = width(quote, glyph);
  // Reserve two blank columns on each side of the optional price.
  if (titleWidth + quoteWidth + 4 <= right)
    return {
      delta,
      right,
      quote,
      x: Math.floor((titleWidth + right - quoteWidth) / 2),
    };
  return { delta, right };
}
export function renderMarket(session) {
  const {
    label,
    change,
    points,
    split,
    night,
    start: fixedStart,
    end: fixedEnd,
  } = session;
  const pixels = new Uint8Array(64 * 32 * 3);
  const put = (x, y, c) => {
    if (x >= 0 && x < 64 && y >= 0 && y < 32) pixels.set(c, 3 * (y * 64 + x));
  };
  function write(s, font, x, y, ink) {
    for (const ch of s) {
      const rows = font[ch].split("/");
      rows.forEach((row, j) =>
        [...row].forEach((v, i) => {
          if (v === "1") put(x + i, y + j, ink);
        }),
      );
      x += rows[0].length + 1;
    }
  }
  const ink = color(change),
    { delta, right, quote, x } = marketHeader(session);
  const title = label || (night ? "S&P FUT" : "S&P 500");
  if (quote) write(quote, glyph, x, 2, [226, 231, 240]);
  if (night && title.endsWith(" FUTURES")) {
    write(title.slice(0, -8), glyph, 0, 0, [122, 183, 255]);
    write("FUTURES", glyph, 0, 6, [122, 183, 255]);
    write(delta, glyph, right, 6, ink);
  } else if (width(title, glyph) + 2 > right) {
    write(title, glyph, 0, 0, night ? [122, 183, 255] : ink);
    write(delta, glyph, right, 6, ink);
  } else {
    write(title, glyph, 0, 2, night ? [122, 183, 255] : ink);
    write(delta, glyph, right, 2, ink);
  }
  const start = fixedStart ?? points[0].t,
    end = fixedEnd ?? points.at(-1).t;
  const xOf = (t) =>
    end === start ? 63 : Math.round((63 * (t - start)) / (end - start));
  const bins = new Map();
  for (const { t, r } of points) bins.set(xOf(t), { t, r });
  const values = points.map((p) => p.r);
  const low = Math.min(0, ...values),
    high = Math.max(0, ...values);
  const span = Math.max(0.05, high - low),
    floor = (high + low - span) / 2;
  const yOf = (r) => 30 - Math.round((19 * (r - floor)) / span),
    zero = yOf(0);
  if (split !== null)
    for (let y = 10; y <= 31; y++) put(xOf(split), y, [50, 58, 74]);
  for (let x = 0; x < 64; x += 2) put(x, zero, [92, 97, 107]);
  function plot(x, r) {
    const y = yOf(r),
      c = ink;
    for (let j = y + 1; j <= 31; j++) {
      if (j !== zero && pixels[(j * 64 + x) * 3] === 0)
        put(
          x,
          j,
          c.map((v) => Math.round(v * 0.16)),
        );
    }
    put(x, y, c);
  }
  let prev;
  for (const [x, { t, r }] of bins) {
    if (prev && t - prev.t <= Math.max(30, (end - start) / 63 + 10)) {
      let prior = prev.r;
      for (let col = prev.x + 1; col <= x; col++) {
        const value =
          col === x
            ? r
            : prev.r + ((r - prev.r) * (col - prev.x)) / (x - prev.x);
        plot(col, value);
        const a = yOf(prior),
          b = yOf(value),
          step = Math.sign(b - a);
        for (let y = a + step; step && y !== b; y += step) put(col, y, ink);
        prior = value;
      }
    } else plot(x, r);
    prev = { x, t, r };
  }
  return pixels;
}
