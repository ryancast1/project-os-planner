import { big, small } from "./elapsed-renderer.mjs";
const white = [248, 248, 248],
  gray = [150, 162, 178],
  ref = 1013.25;
const font = {
  ...small,
  h: "100/100/110/101/101",
  P: "110/101/110/100/100",
  a: "000/110/011/101/111",
};
const palette = [
  [993, 169, 80, 255],
  [1000, 58, 112, 255],
  [1007.5, 34, 218, 255],
  [1015, 52, 230, 133],
  [1025, 255, 222, 61],
  [1033, 255, 126, 39],
];
export function color(p) {
  const b = palette.findIndex((stop) => p <= stop[0]);
  if (b <= 0) return palette[b < 0 ? palette.length - 1 : 0].slice(1);
  const a = palette[b - 1],
    z = palette[b],
    f = (p - a[0]) / (z[0] - a[0]);
  return a.slice(1).map((v, i) => Math.round(v + (z[i + 1] - v) * f));
}
export function renderBarometer({ samples, now }) {
  const points = [...samples]
    .filter(
      ([t, p]) => t >= now - 172800 && t <= now + 60 && Number.isFinite(p),
    )
    .sort(([a], [b]) => a - b);
  if (!points.length) throw Error("No pressure");
  const [end, current] = points.at(-1);
  const target = end - 10800;
  const near = points.reduce((a, b) =>
    Math.abs(b[0] - target) < Math.abs(a[0] - target) ? b : a,
  );
  const delta =
    Math.abs(near[0] - target) <= 600 && points[0][0] <= target
      ? Math.round((current - near[1]) * 10) / 10
      : null;
  const rgb = new Uint8Array(64 * 32 * 3);
  const put = (x, y, c) => rgb.set(c, 3 * (64 * y + x));
  function draw(s, x, y, f, c) {
    for (const ch of s) {
      const rows = f[ch].split("/");
      rows.forEach((row, j) =>
        [...row].forEach((v, i) => {
          if (v === "1") put(x + i, y + j, c);
        }),
      );
      x += rows[0].length + 1;
    }
    return x;
  }
  draw("hPa", draw(current.toFixed(1), 1, 1, big, white) + 1, 3, font, gray);
  const bins = new Map();
  for (const [t, p] of points) {
    const x = Math.min(62, 1 + Math.floor(((t - now + 172800) * 62) / 172800));
    const bin = bins.get(x) ?? [];
    bin.push(p);
    bins.set(x, bin);
  }
  const data = [...bins].map(([x, ps]) => [
    x,
    ps.reduce((a, b) => a + b) / ps.length,
  ]);
  data.at(-1)[1] = current;
  const values = data.map((d) => d[1]),
    lo = Math.min(...values),
    hi = Math.max(...values);
  const range = Math.max(4, hi - lo);
  let base = (hi + lo - range) / 2;
  if (ref > base + range && ref - lo <= range) base = ref - range;
  if (ref < base && hi - ref <= range) base = ref;
  const yOf = (p) => 30 - Math.round((19 * (p - base)) / range);
  if (ref >= base && ref <= base + range)
    for (let x = 1; x < 63; x += 2) put(x, yOf(ref), [83, 85, 103]);
  let prev;
  for (const [x, p] of data) {
    const y = yOf(p),
      ink = color(p);
    for (let j = y + 1; j < 32; j++)
      if (rgb[3 * (64 * j + x)] === 0)
        put(
          x,
          j,
          ink.map((v) => Math.round(v * 0.12)),
        );
    if (prev && x === prev.x + 1) {
      const step = Math.sign(y - prev.y);
      for (let j = prev.y + step; step && j !== y; j += step)
        put(x, j, color(base + ((30 - j) * range) / 19));
    }
    put(x, y, ink);
    prev = { x, y };
  }
  put(prev.x, prev.y, white);
  const plain = rgb.slice();
  if (delta === null) {
    draw("3h", 44, 3, font, gray);
    for (let x of [55, 56, 57, 60, 61, 62]) put(x, 5, gray);
  } else {
    const v = Math.abs(delta),
      steady = v <= 0.5;
    const ink = steady ? gray : delta > 0 ? [66, 237, 121] : [255, 84, 75];
    const start = v >= 10 ? 46 : 51;
    draw(v.toFixed(1), start, 1, big, ink);
    const x = start - 5;
    if (delta === 0) {
      for (let i = -2; i <= 2; i++) put(x + i, 4, ink);
    } else {
      const sign = delta > 0 ? 1 : -1;
      for (let i = -3; i <= 3; i++) put(x, 4 + i, ink);
      for (let i = 1; i <= 2; i++)
        for (let dx of [-i, i]) put(x + dx, 4 + (i - 3) * sign, ink);
    }
  }
  return { delta, frames: Math.abs(delta) > 6 ? [rgb, plain] : [rgb] };
}
