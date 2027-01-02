import { big, small, clock } from "./elapsed-renderer.mjs";

const aqua = [64, 240, 240],
  white = [240, 240, 240],
  muted = [144, 144, 144];

const dayMs = 86400000;
function monthEndGuides(length, endDate) {
  const guides = new Set();
  if (length < 2) return guides;
  // Work in calendar dates at UTC midnight so DST cannot shift a column.
  const date = new Date(endDate);
  date.setUTCDate(date.getUTCDate() + 1);
  date.setUTCDate(0);
  while (endDate - date.getTime() < length * dayMs) {
    const daysAgo = (endDate - date.getTime()) / dayMs;
    guides.add(Math.round((63 * (length - 1 - daysAgo)) / (length - 1)));
    date.setUTCDate(0);
  }
  return guides;
}

export function renderTrich(today, seconds, values, hours, slot, guides) {
  const rgb = new Uint8Array(64 * 32 * 3);
  function line(text, font, y, scale, ink) {
    const glyphs = [...text].map((c) => font[c].split("/"));
    const width = glyphs.reduce((w, g) => w + g[0].length + 1, -1) * scale;
    if (width > 64) throw Error("Line too wide");
    let x = ink === aqua ? 1 : 63 - width;
    for (const glyph of glyphs) {
      const color = glyph[0].length === 1 ? muted : ink;
      glyph.forEach((row, j) => {
        for (let i = 0; i < row.length; i++)
          if (row[i] === "1") {
            for (let a = 0; a < scale; a++)
              for (let b = 0; b < scale; b++) {
                rgb.set(
                  color,
                  3 * (64 * (y + j * scale + b) + x + i * scale + a),
                );
              }
          }
      });
      x += (glyph[0].length + 1) * scale;
    }
  }
  const timer = clock(seconds);
  line(String(today), big, 1, 1, aqua);
  line(timer, timer.length > 12 ? small : big, 1, 1, white);
  const last = values.length - 1;
  const hi = values.reduce((max, value) => Math.max(max, value), 0);
  const put = (x, y, c) => rgb.set(c, 3 * (y * 64 + x));
  if (hours) {
    const peak = Math.max(1, ...hours);
    for (let i = 0; i < 24; i++) {
      // One pixel per hour with a one-pixel gap, centered.
      const x = 8 + 2 * i;
      const height = hours[i]
        ? Math.max(1, Math.round((19 * hours[i]) / peak))
        : 0;
      const ink = i === slot ? white : aqua;
      put(x, 31, i === slot ? white : [64, 64, 64]);
      for (let y = 30 - height; y < 30; y++) put(x, y, ink);
    }
    return rgb;
  }
  for (const x of guides) {
    for (let y = 11; y < 32; y++) put(x, y, [64, 64, 64]);
  }
  let prev;
  for (let x = 0; x < 64; x++) {
    const pos = (x * last) / 63,
      k = Math.floor(pos);
    const v =
      values[k] + (values[Math.min(last, k + 1)] - values[k]) * (pos - k);
    const y = hi === 0 ? 31 : 31 - Math.round((20 * v) / hi);
    if (!guides.has(x)) for (let j = y + 1; j < 32; j++) put(x, j, [0, 0, 64]);
    if (prev !== undefined) {
      const step = Math.sign(y - prev);
      for (let j = prev + step; step && j !== y; j += step) put(x, j, aqua);
    }
    put(x, y, x === 63 ? white : aqua);
    prev = y;
  }
  return rgb;
}

const localHour = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "numeric",
  hourCycle: "h23",
});
export function sequence(
  { today, lastMs, nextBoundaryMs, trend, hours },
  now,
  dwell,
  midpoint,
) {
  if (
    ![today, lastMs, nextBoundaryMs].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    lastMs > now + 2000 ||
    !Array.isArray(trend) ||
    trend.length < 2 ||
    !trend.every((n) => Number.isFinite(n) && n >= 0)
  )
    throw Error("Invalid stats");
  if (
    hours &&
    (hours.length !== 24 ||
      !hours.every((n) => Number.isSafeInteger(n) && n >= 0) ||
      hours.reduce((a, b) => a + b, 0) > today)
  )
    throw Error("Invalid hourly counts");
  const current = trend.slice(-121, -1),
    next = trend.slice(-120);
  // The next 04:00 New York rollover always falls on the same UTC date.
  const nextDate = Math.floor(nextBoundaryMs / dayMs) * dayMs;
  const currentGuides = monthEndGuides(current.length, nextDate - dayMs);
  const nextGuides = monthEndGuides(next.length, nextDate);
  // Only split a timer tick when an odd duration falls between seconds.
  const delays = Array(dwell).fill(1000);
  if (midpoint > 0 && midpoint < dwell && !Number.isInteger(midpoint))
    delays.splice(Math.floor(midpoint), 1, 500, 500);
  let ms = 0;
  const frames = delays.map((delay) => {
    const tick = Math.floor(ms / 1000);
    const at = now + tick * 1000;
    const hourly = ms < midpoint * 1000;
    ms += delay;
    const rollover = at >= nextBoundaryMs;
    const bars =
      hourly && hours ? (rollover ? Array(24).fill(0) : hours) : undefined;
    const slot = bars ? (Number(localHour.format(at)) + 20) % 24 : undefined;
    return renderTrich(
      rollover ? 0 : today,
      Math.max(0, Math.floor((at - lastMs) / 1000)),
      rollover ? next : current,
      bars,
      slot,
      rollover ? nextGuides : currentGuides,
    );
  });
  return { frames, delays };
}
