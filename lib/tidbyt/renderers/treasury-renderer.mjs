const font = {
  0: "111/101/101/101/111",
  1: "010/110/010/010/111",
  2: "111/001/111/100/111",
  3: "111/001/111/001/111",
  4: "101/101/111/001/001",
  5: "111/100/111/001/111",
  6: "111/100/111/101/111",
  7: "111/001/010/010/010",
  8: "111/101/111/101/111",
  9: "111/101/111/001/111",
  A: "010/101/111/101/101",
  B: "110/101/110/101/110",
  D: "110/101/101/101/110",
  E: "111/100/110/100/111",
  I: "111/010/010/010/111",
  L: "100/100/100/100/111",
  N: "101/111/111/111/101",
  P: "110/101/110/100/100",
  R: "110/101/110/101/101",
  S: "111/100/111/001/111",
  T: "111/010/010/010/010",
  U: "101/101/101/101/111",
  Y: "101/101/010/010/010",
  "%": "101/001/010/100/101",
  "+": "000/010/111/010/000",
  "-": "000/000/111/000/000",
  ".": "0/0/0/0/1",
  " ": "0/0/0/0/0",
};
const W = 64,
  H = 32;
function width(s, k = 1) {
  return (
    [...s].reduce((n, c) => n + (font[c].split("/")[0].length + 1) * k, 0) - k
  );
}
function frame(rate, values, base, period) {
  const a = new Uint8Array(W * H * 3),
    gray = [130, 145, 158],
    white = [235, 235, 235],
    delta = Math.round((rate - base) * 100),
    c = delta >= 0 ? [76, 210, 122] : [255, 88, 85];
  const p = (x, y, color) => {
    if (x >= 0 && x < W && y >= 0 && y < H) a.set(color, (y * W + x) * 3);
  };
  function label(s, x, y, color, k = 1) {
    for (const ch of s) {
      const rows = font[ch].split("/");
      rows.forEach((r, j) =>
        [...r].forEach((v, i) => {
          if (v === "1")
            for (let dy = 0; dy < k; dy++)
              for (let dx = 0; dx < k; dx++)
                p(x + i * k + dx, y + j * k + dy, color);
        }),
      );
      x += (rows[0].length + 1) * k;
    }
  }
  function line(x, y, X, Y, col) {
    let dx = Math.abs(X - x),
      sx = x < X ? 1 : -1,
      dy = -Math.abs(Y - y),
      sy = y < Y ? 1 : -1,
      e = dx + dy;
    while (true) {
      p(x, y, col);
      if (x === X && y === Y) break;
      let e2 = 2 * e;
      if (e2 >= dy) {
        e += dy;
        x += sx;
      }
      if (e2 <= dx) {
        e += dx;
        y += sy;
      }
    }
  }
  label("US", 1, 1, gray);
  label("10Y", 1, 7, gray);
  let s = rate.toFixed(2) + "%";
  label(s, Math.floor((64 - width(s, 2)) / 2), 1, white, 2);
  label(period, 63 - width(period), 1, gray);
  s = (delta >= 0 ? "+" : "") + delta;
  label(s, 63 - width(s), 7, c);
  line(1, 13, 62, 13, [35, 35, 35]);
  line(1, 30, 62, 30, [35, 35, 35]);
  let lo = Math.min(...values),
    hi = Math.max(...values);
  let pts = values.map((v, i) => [
    1 + Math.round((i * 61) / Math.max(1, values.length - 1)),
    30 - Math.round(((v - lo) / (hi - lo || 1)) * 17),
  ]);
  pts.forEach(([x, y], i) => (i ? line(...pts[i - 1], x, y, c) : p(x, y, c)));
  return a;
}
export function treasuryFrames({ rate, day, year, prior }) {
  if (
    !Number.isFinite(rate) ||
    !Number.isFinite(prior) ||
    ![day, year].every(
      (values) =>
        Array.isArray(values) &&
        values.length > 0 &&
        values.length <= 512 &&
        values.every(Number.isFinite),
    )
  )
    throw Error("Invalid series");
  return [frame(rate, day, prior, "1D"), frame(rate, year, year[0], "1Y")];
}
