import { small } from "./fonts.mjs";

const glyph = {
  ...small,
  Y: "101/101/010/010/010",
  O: "111/101/101/101/111",
  I: "111/010/010/010/111",
  L: "100/100/100/100/111",
  B: "110/101/110/101/110",
  T: "111/010/010/010/010",
  C: "111/100/100/100/111",
  P: "110/101/110/100/100",
  "%": "101/001/010/100/101",
  "-": "000/000/111/000/000",
  "↑": "00100/01110/11111/00100/00100",
  "↓": "00100/00100/11111/01110/00100",
};
const width = (text) =>
  [...text].reduce((w, ch) => w + glyph[ch].indexOf("/") + 1, -1);
function fit(value, places, unit, space) {
  for (let i = places; i >= 0; i--) {
    const text = value.toFixed(i) + unit;
    if (width(text) <= space) return text;
  }
  return "--";
}

export function columns(quote) {
  // Reserve enough width for oil over $100 and six-digit BTC.
  return [
    ["10Y", quote?.treasury, 0, 18],
    ["OIL", quote?.oil, 19, 21],
    ["BTC", quote?.bitcoin, 41, 23],
  ].map(([name, q, left, space]) => {
    const yieldRate = name === "10Y";
    const { price, prior } = q ?? {};
    const valid = [price, prior].every((x) => Number.isFinite(x) && x > 0);
    const change = valid
      ? yieldRate
        ? (price - prior) * 100
        : (price / prior - 1) * 100
      : 0;
    const amount = valid
      ? fit(price, name === "BTC" ? 0 : 2, yieldRate ? "%" : "", space)
      : "--";
    const move = valid
      ? fit(Math.abs(change), yieldRate ? 1 : 2, yieldRate ? "BP" : "%", space)
      : "--";
    const direction = !valid ? "-" : change > 0 ? "↑" : change < 0 ? "↓" : "-";
    const color =
      change > 0
        ? [67, 236, 129]
        : change < 0
          ? [255, 79, 85]
          : [151, 166, 184];
    return { left, space, color, lines: [name, amount, direction, move] };
  });
}

export function renderMarkets(quote) {
  const pixels = new Uint8Array(64 * 32 * 3);
  const put = (x, y, c) => pixels.set(c, 3 * (64 * y + x));
  for (const x of [18, 40])
    for (let y = 1; y < 31; y++) put(x, y, [32, 42, 52]);
  for (const { left, space, color, lines } of columns(quote)) {
    lines.forEach((text, i) => {
      let x = left + Math.floor((space - width(text)) / 2);
      const y = [1, 9, 17, 25][i];
      for (const ch of text) {
        const rows = glyph[ch].split("/");
        rows.forEach((row, j) =>
          [...row].forEach((v, k) => {
            if (v === "1") put(x + k, y + j, color);
          }),
        );
        x += rows[0].length + 1;
      }
    });
  }
  return pixels;
}
