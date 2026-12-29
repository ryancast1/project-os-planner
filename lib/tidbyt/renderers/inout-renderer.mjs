import { big } from "./elapsed-renderer.mjs";
const labels = {
  I: "111/010/010/010/111",
  n: "000/000/110/101/101",
  O: "111/101/101/101/111",
  u: "000/000/101/101/111",
  t: "010/111/010/010/011",
};
const digits = {
  ...big,
  "°": "111/101/111/000/000/000/000",
  "-": "000/000/000/111/000/000/000",
};
export function renderInOut(inside, outside) {
  const p = new Uint8Array(64 * 32 * 3);
  function put(x, y, c) {
    if (x >= 0 && x < 64 && y >= 0 && y < 32) p.set(c, 3 * (y * 64 + x));
  }
  const width = (s, f) =>
    [...s].reduce((w, ch) => w + f[ch].indexOf("/") + 1, -1);
  function draw(s, f, center, y, k, c) {
    let x = Math.floor(center - (width(s, f) * k) / 2);
    for (const ch of s) {
      const rows = f[ch].split("/");
      rows.forEach((r, j) =>
        [...r].forEach((v, i) => {
          if (v === "1")
            for (let a = 0; a < k; a++)
              for (let b = 0; b < k; b++) put(x + i * k + a, y + j * k + b, c);
        }),
      );
      x += (rows[0].length + 1) * k;
    }
  }
  for (let y = 2; y < 30; y++) put(31, y, [40, 40, 40]);
  for (const [center, label, val] of [
    [15.5, "In", inside],
    [48, "Out", outside],
  ]) {
    draw(label, labels, center, 3, 1, [170, 170, 170]);
    const s = String(val) + "°";
    draw(
      s,
      digits,
      center,
      13,
      width(s, digits) * 2 <= 29 ? 2 : 1,
      [240, 240, 240],
    );
  }
  return p;
}
