const localDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
function dateKey(time) {
  const parts = Object.fromEntries(
    localDate.formatToParts(time).map(({ type, value }) => [type, value]),
  );
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day);
}

// Match local calendar dates explicitly. The source also contains yesterday.
export function selectWeek(daily, now = Date.now()) {
  const first = dateKey(now);
  const byDate = new Map(daily.time.map((s, i) => [dateKey(s * 1000), i]));
  return Array.from({ length: 7 }, (_, i) => {
    const date = first + i * 86400000;
    const k = byDate.get(date);
    const lo = daily.temperature_2m_min[k],
      hi = daily.temperature_2m_max[k];
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo > hi)
      throw Error("Incomplete 7-day forecast");
    return {
      date: new Date(date).toISOString().slice(0, 10),
      day: "SMTWTFS"[new Date(date).getUTCDay()],
      low: Math.round(lo),
      high: Math.round(hi),
    };
  });
}

const font = {
  0: "111/101/101/101/111",
  1: "010/110/010/010/111",
  2: "111/001/111/100/111",
  3: "111/001/011/001/111",
  4: "101/101/111/001/001",
  5: "111/100/111/001/111",
  6: "111/100/111/101/111",
  7: "111/001/010/010/010",
  8: "111/101/111/101/111",
  9: "111/101/111/001/111",
  "-": "00/00/11/00/00",
  S: "111/100/111/001/111",
  M: "10001/11011/10101/10001/10001",
  T: "11111/00100/00100/00100/00100",
  W: "10001/10001/10101/10101/01010",
  F: "111/100/110/100/100",
};
const palette = [
  [60, 132, 255],
  [39, 202, 248],
  [61, 221, 175],
  [251, 212, 80],
  [255, 126, 54],
];
function temperatureColor(t) {
  const n = t * (palette.length - 1),
    k = Math.min(palette.length - 2, Math.floor(n));
  return palette[k].map((v, i) =>
    Math.round(v + (palette[k + 1][i] - v) * (n - k)),
  );
}
export function renderWeek(days) {
  if (days.length !== 7) throw Error("Expected seven days");
  const pixels = new Uint8Array(64 * 32 * 3);
  const dot = (x, y, c) => pixels.set(c, 3 * (64 * y + x));
  function text(value, x, y, color) {
    const s = String(value);
    const glyphs = [...s].map((c, i) =>
      s.length === 3 && i === 0 && c === "1"
        ? "1/1/1/1/1".split("/")
        : font[c].split("/"),
    );
    const width = glyphs.reduce((sum, g) => sum + g[0].length + 1, 0) - 1;
    x -= Math.floor(width / 2);
    for (const g of glyphs) {
      g.forEach((row, j) =>
        [...row].forEach((p, i) => {
          if (p === "1") dot(x + i, y + j, color);
        }),
      );
      x += g[0].length + 1;
    }
  }
  const cold = Math.min(...days.map((d) => d.low)),
    hot = Math.max(...days.map((d) => d.high));
  const y = (t) =>
    hot === cold ? 18 : 25 - Math.round((13 * (t - cold)) / (hot - cold));
  days.forEach(({ day, low, high }, i) => {
    const x = 4 + 9 * i;
    text(day, x, 0, i === 0 ? [78, 241, 214] : [153, 165, 186]);
    text(high, x, 6, [245, 245, 245]);
    text(low, x, 27, [137, 190, 245]);
    const top = y(high),
      bottom = y(low);
    for (let row = 12; row <= 25; row++) {
      if (row < top || row > bottom) {
        dot(x, row, [30, 39, 52]);
        continue;
      }
      const radius =
        bottom - top > 2 && (row === top || row === bottom) ? 1 : 2;
      const color = temperatureColor((25 - row) / 13);
      for (let dx = -radius; dx <= radius; dx++) dot(x + dx, row, color);
    }
  });
  return pixels;
}
