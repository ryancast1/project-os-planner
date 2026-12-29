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
  "-": "000/000/111/000/000",
  "°": "111/101/111/000/000",
  F: "111/100/110/100/100",
  H: "101/101/111/101/101",
  L: "100/100/100/100/111",
  A: "010/101/111/101/101",
  P: "110/101/110/100/100",
  M: "101/111/111/101/101",
  " ": "0/0/0/0/0",
};
export function renderWeather({ current, values, hour, high, low }) {
  if (
    !Number.isFinite(current) ||
    values.length < 2 ||
    !values.every(Number.isFinite) ||
    !Number.isFinite(hour)
  )
    throw Error("Invalid weather data");
  const p = new Uint8Array(64 * 32 * 3),
    white = [240, 240, 240],
    gray = [145, 151, 158],
    blue = [70, 170, 255],
    warm = [255, 160, 65],
    past = [120, 180, 220],
    grid = [32, 42, 50];
  function pixel(x, y, c) {
    if (x >= 0 && x < 64 && y >= 0 && y < 32) p.set(c, (y * 64 + x) * 3);
  }
  function txt(s, x, y, c, k = 1) {
    for (const ch of String(s)) {
      const rows = font[ch].split("/");
      rows.forEach((r, j) =>
        [...r].forEach((v, i) => {
          if (v === "1")
            for (let dy = 0; dy < k; dy++)
              for (let dx = 0; dx < k; dx++)
                pixel(x + i * k + dx, y + j * k + dy, c);
        }),
      );
      x += (rows[0].length + 1) * k;
    }
  }
  function line(x, y, X, Y, c) {
    let dx = Math.abs(X - x),
      sx = x < X ? 1 : -1,
      dy = -Math.abs(Y - y),
      sy = y < Y ? 1 : -1,
      e = dx + dy;
    while (true) {
      pixel(x, y, c);
      if (x === X && y === Y) break;
      let q = 2 * e;
      if (q >= dy) {
        e += dy;
        x += sx;
      }
      if (q <= dx) {
        e += dx;
        y += sy;
      }
    }
  }
  const min = Math.min(...values, current),
    max = Math.max(...values, current),
    range = Math.max(max - min, 4),
    mid = (max + min) / 2,
    lo = mid - range / 2,
    hi = mid + range / 2;
  const temp = String(Math.round(current));
  txt(temp, 1, 1, white, 2);
  txt("°", 1 + temp.length * 8, 1, white);
  txt("F", 5 + temp.length * 8, 1, gray);
  const highLabel = "H " + Math.round(high ?? max),
    lowLabel = "L " + Math.round(low ?? min);
  const width = (s) =>
    [...s].reduce((n, c) => n + font[c].split("/")[0].length + 1, 0) - 1;
  txt(highLabel, 64 - width(highLabel), 0, warm);
  txt(lowLabel, 64 - width(lowLabel), 6, blue);
  const xx = (h) => Math.round(1 + (h * 61) / 23),
    yy = (t) =>
      Math.max(12, Math.min(25, 25 - Math.round(((t - lo) / (hi - lo)) * 13)));
  line(1, 25, 62, 25, grid);
  for (const h of [0, 6, 12, 18, 23]) pixel(xx(h), 26, gray);
  const nowX = xx(Math.max(0, Math.min(23, hour)));
  for (let y = 12; y <= 25; y += 2) pixel(nowX, y, gray);
  for (let i = 1; i < values.length; i++)
    line(
      xx(i - 1),
      yy(values[i - 1]),
      xx(i),
      yy(values[i]),
      i <= hour ? past : blue,
    );
  const nowY = yy(current);
  for (let x = -1; x <= 1; x++)
    for (let y = -1; y <= 1; y++) pixel(nowX + x, nowY + y, white);
  txt("12A", 0, 27, gray);
  txt("12P", 26, 27, gray);
  txt("12A", 53, 27, gray);
  return p;
}
