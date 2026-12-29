import { big, small } from "./fonts.mjs";
const font = {
  ...small,
  W: "10101/10101/10101/10101/01010",
  P: "110/101/110/100/100",
  B: "110/101/110/101/110",
  R: "110/101/110/101/101",
  A: "010/101/111/101/101",
  I: "111/010/010/010/111",
  N: "1001/1101/1011/1001/1001",
  H: "101/101/111/101/101",
  T: "111/010/010/010/010",
  E: "111/100/110/100/111",
  "/": "001/001/010/100/100",
  " ": "00/00/00/00/00",
  "-": "000/000/111/000/000",
};
Object.assign(font, {
  L: "100/100/100/100/111",
  S: "011/100/010/001/110",
  O: font[0],
  K: "101/101/110/101/101",
  D: "110/101/101/101/110",
});
function frame(data, rate) {
  const p = new Uint8Array(64 * 32 * 3);
  const wet = data?.rate > 0;
  const mint = [30, 235, 184],
    sky = [101, 207, 255],
    white = [249, 252, 255];
  function pixel(x, y, c) {
    if (x < 0 || x >= 64 || y < 0 || y >= 32) throw Error("overflow");
    p.set(c, (y * 64 + x) * 3);
  }
  function label(str, mid, y, c, space = 1) {
    const glyphs = [...str].map((ch) => font[ch].split("/"));
    let x = Math.round(
      mid - (glyphs.reduce((n, g) => n + g[0].length + space, 0) - space) / 2,
    );
    for (const g of glyphs) {
      g.forEach((row, j) =>
        [...row].forEach((v, i) => {
          if (v === "1") pixel(x + i, y + j, c);
        }),
      );
      x += g[0].length + space;
    }
  }
  if (wet) {
    const widths = [2, 3, 4, 7, 8, 9, 9, 8, 7];
    widths.forEach((r, j) => {
      for (let x = 10 - r; x <= 10 + r; x++)
        pixel(x, 2 + j, j < 6 ? white : j < 8 ? [164, 204, 237] : sky);
    });
    for (const [x, y] of [
      [5, 12],
      [13, 12],
      [8, 16],
      [16, 16],
    ]) {
      pixel(x, y, [16, 118, 240]);
      pixel(x, y + 1, [27, 144, 255]);
      pixel(x - (y === 16 ? 1 : 0), y + 2, sky);
    }
  }
  const mid = wet ? 43 : 32;
  label("LAST 24H", mid, 1, sky);
  if (!data) label("NO DATA", mid, 12, white);
  else {
    const s = data.last24 == null ? "--" : data.last24.toFixed(2);
    const width = s.length === 5 ? 6 : 7;
    const numWidth = s.length === 2 ? 15 : (s.length - 1) * (width + 1) + 2;
    let x = Math.round(mid - (numWidth + 9) / 2);
    for (const ch of s) {
      if (ch === ".") {
        for (let j = 19; j < 21; j++)
          for (let i = 0; i < 2; i++) pixel(x + i, j, mint);
        x += 3;
        continue;
      }
      if (ch === "-") {
        for (let i = 0; i < 7; i++)
          for (let j = 14; j <= 15; j++) pixel(x + i, j, white);
        x += 8;
        continue;
      }
      const rows = big[ch].split("/");
      for (let j = 0; j < 13; j++)
        for (let i = 0; i < width; i++) {
          if (
            rows[[0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 6, 6][j]][
              Math.floor((4 * i) / width)
            ] === "1"
          )
            pixel(x + i, j + 8, white);
        }
      x += width + 1;
    }
    label("IN", x + 4, 16, mint);
  }
  for (let x = 1; x < 63; x++) pixel(x, 23, [13, 62, 92]);
  const week = data?.last7 == null ? "--" : data.last7.toFixed(2);
  const line = rate
    ? "NOW " + data.rate.toFixed(2) + " IN/HR"
    : "WEEK " + week + " IN";
  label(line, 32, 26, mint, line.length > 13 ? 1 : 2);
  return p;
}
export function rainFrames(data) {
  return data?.rate > 0
    ? [frame(data, true), frame(data, false)]
    : [frame(data, false)];
}
