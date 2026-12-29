import { small } from "./elapsed-renderer.mjs";

const label = {
  ...small,
  C: "111/100/100/100/111",
  O: "010/101/101/101/010",
  "-": "000/000/111/000/000",
  "%": "10001/00010/00100/01000/10001",
  "°": "111/101/111/000/000",
  F: "111/100/110/100/100",
};
export function renderIndoor({ celsius, humidity, co2, now, samples }) {
  if (!Number.isFinite(celsius) || celsius < -50 || celsius > 70)
    throw Error("Invalid indoor reading");
  const pixels = new Uint8Array(64 * 32 * 3);
  const aqua = [113, 217, 217],
    white = [245, 245, 245];
  function width(text, font, scale) {
    return (
      ([...text].reduce((w, c) => w + font[c].indexOf("/") + 1, 0) - 1) * scale
    );
  }
  function draw(text, font, x, y, scale, color) {
    for (const char of text) {
      const glyph = font[char].split("/");
      glyph.forEach((row, j) =>
        [...row].forEach((p, i) => {
          if (p === "1")
            for (let dy = 0; dy < scale; dy++)
              for (let dx = 0; dx < scale; dx++) {
                pixels.set(
                  color,
                  3 * ((y + j * scale + dy) * 64 + x + i * scale + dx),
                );
              }
        }),
      );
      x += (glyph[0].length + 1) * scale;
    }
  }
  const reading = ((celsius * 9) / 5 + 32).toFixed(1);
  const scale = width(reading, label, 2) <= 28 ? 2 : 1;
  draw(reading, label, 1, 1, scale, white);
  draw("°F", label, 2 + width(reading, label, scale), 1, 1, aqua);
  const rh =
    Number.isFinite(humidity) && humidity >= 0 && humidity <= 100
      ? Math.round(humidity)
      : "--";
  const ppm =
    Number.isFinite(co2) && co2 > 0 && co2 < 100000
      ? String(Math.round(co2))
      : "--";
  const gold = [255, 193, 91];
  draw(rh + "%", label, 63 - width(rh + "%", label, 1), 0, 1, aqua);
  const start = 63 - width(ppm, label, 1);
  draw("CO", label, start - 13, 6, 1, gold);
  draw("2", label, start - 5, 7, 1, gold);
  draw(ppm, label, start, 6, 1, gold);

  // Place the newest sample in each column, preserving time gaps.
  const columns = new Map();
  for (const [time, temp] of [...samples].sort(([a], [b]) => a - b)) {
    const age = now - time;
    if (age < 0 || age > 86400 || !Number.isFinite(temp)) continue;
    columns.set(62 - Math.round((age * 61) / 86400), temp);
  }
  const values = [...columns.values(), celsius];
  const low = Math.min(...values),
    high = Math.max(...values);
  const range = Math.max(high - low, 2 / 1.8);
  const floor = (low + high - range) / 2;
  const put = (x, y, color) => pixels.set(color, 3 * (y * 64 + x));
  for (const x of [1, 16, 32, 47, 62]) {
    for (let y = 14; y <= 30; y += 3) put(x, y, [34, 46, 57]);
  }
  const blue = [75, 176, 249];
  let previous;
  for (const [x, temp] of columns) {
    const y = 30 - Math.round((16 * (temp - floor)) / range);
    if (previous && previous.x === x - 1) {
      const step = Math.sign(y - previous.y);
      for (let row = previous.y + step; step && row !== y; row += step)
        put(x, row, blue);
    }
    put(x, y, blue);
    previous = { x, y };
  }
  if (previous) {
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        if (Math.abs(dx) + Math.abs(dy) <= 1)
          put(previous.x + dx, previous.y + dy, white);
      }
  }
  return pixels;
}
