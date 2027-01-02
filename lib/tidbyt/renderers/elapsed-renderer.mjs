import { big, small } from "./fonts.mjs";
const white = [240, 240, 240],
  muted = [144, 144, 144],
  accent = [64, 240, 240],
  rule = [64, 64, 64];
export function clock(seconds) {
  const pad = (n) => String(n).padStart(2, "0");
  const hours = Math.floor(seconds / 3600);
  const mmss = pad(Math.floor(seconds / 60) % 60) + ":" + pad(seconds % 60);
  return hours ? hours + ":" + mmss : mmss;
}
export function renderElapsed(seconds, count, avg7, drinks, avg30) {
  const pixels = new Uint8Array(64 * 32 * 3);
  const pixel = (x, y, c) => pixels.set(c, 3 * (64 * y + x));
  function write(text, left, right, y, font, color, scale = 1) {
    const glyphs = [...text].map((c) => font[c].split("/"));
    const width = glyphs.reduce((w, r) => w + r[0].length + 1, 0) - 1;
    const out = Math.min(right - left, width * scale),
      start = left + Math.floor((right - left - out) / 2);
    let x = 0;
    for (const glyph of glyphs) {
      for (let j = 0; j < glyph.length; j++)
        for (let i = 0; i < glyph[j].length; i++)
          if (glyph[j][i] === "1") {
            const a = start + Math.round(((x + i) * out) / width),
              b = start + Math.round(((x + i + 1) * out) / width);
            for (let u = a; u < b; u++)
              for (let v = 0; v < scale; v++)
                pixel(u, y + j * scale + v, color);
          }
      x += glyph[0].length + 1;
    }
  }
  for (let y = 2; y <= 29; y++) pixel(27, y, rule);
  const timer = clock(seconds);
  write(drinks.toFixed(1), 0, 27, 4, small, white, 2);
  write(
    timer,
    29,
    64,
    timer.length > 8 ? 6 : 5,
    timer.length > 8 ? small : big,
    white,
  );
  write(avg30.toFixed(1), 0, 27, 20, big, accent);
  // Center the pair as a unit. Separate the dot from both values by 3 pixels.
  const n = String(count),
    avg = avg7.toFixed(1);
  const compact = n.length + avg.length > 7;
  const font = compact ? small : big,
    step = compact ? 4 : 5;
  const w = n.length * step - 1,
    aw = avg.length * step - (step - 1);
  const gap = Math.max(1, Math.min(3, Math.floor((35 - w - aw - 2) / 2)));
  const start = 29 + Math.floor((35 - w - aw - 2 - 2 * gap) / 2);
  const dot = start + w + gap;
  write(n, start, start + w, compact ? 21 : 20, font, white);
  for (let x = dot; x < dot + 2; x++)
    for (let y = 22; y < 24; y++) pixel(x, y, muted);
  write(
    avg,
    dot + 2 + gap,
    dot + 2 + gap + aw,
    compact ? 21 : 20,
    font,
    accent,
  );
  return pixels;
}
export function sequence(stats, now = Date.now(), seconds = 15) {
  const {
    lastMs,
    today,
    week,
    drinks,
    month,
    nextBoundaryMs,
    nextWeek,
    nextMonth,
  } = stats;
  if (
    ![lastMs, today, week, nextBoundaryMs, nextWeek].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    ![drinks, month, nextMonth].every((n) => Number.isFinite(n) && n >= 0) ||
    lastMs > now + 2000
  )
    throw Error("Invalid input");
  // Compensate for Tidbyt delivery lag only on the Vices clock.
  const base = Math.max(0, Math.floor((now - lastMs) / 1000)) + 6;
  return Array.from({ length: Math.min(seconds, 15) }, (_, i) => {
    const rollover = now + 1000 * i >= nextBoundaryMs;
    return renderElapsed(
      base + i,
      rollover ? 0 : today,
      (rollover ? nextWeek : week) / 7,
      rollover ? 0 : drinks,
      (rollover ? nextMonth : month) / 30,
    );
  });
}

export { big, small };
