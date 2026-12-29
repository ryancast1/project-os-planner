// The panel plays the minute changes locally, including across both DST shifts.
const formatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

const digits = [
  [14, 17, 17, 17, 17, 17, 14],
  [4, 12, 4, 4, 4, 4, 14],
  [14, 17, 1, 2, 4, 8, 31],
  [30, 1, 1, 14, 1, 1, 30],
  [2, 6, 10, 18, 31, 2, 2],
  [31, 16, 16, 30, 1, 1, 30],
  [14, 16, 16, 30, 17, 17, 14],
  [31, 1, 2, 4, 8, 8, 8],
  [14, 17, 17, 14, 17, 17, 14],
  [14, 17, 17, 15, 1, 1, 14],
];

export function clockFace(at) {
  const label = formatter.format(at).split(/\s/)[0];
  const frame = Buffer.alloc(64 * 32 * 3);
  // Two pixels per stroke and a steady colon for a readable, quiet clock.
  const width = (label.length - 1) * 12 + 4;
  let x = (64 - width) / 2;
  for (const ch of label) {
    const colon = ch === ":";
    const rows = colon ? [0, 0, 1, 0, 1, 0, 0] : digits[ch];
    const columns = colon ? 1 : 5;
    for (let y = 0; y < 7; y++) {
      for (let i = 0; i < columns; i++) {
        if (!(rows[y] & (1 << (columns - i - 1)))) continue;
        const pos = (9 + 2 * y) * 64 + x + 2 * i;
        for (const offset of [0, 1, 64, 65])
          frame.writeUIntBE(0xff932e, (pos + offset) * 3, 3);
      }
    }
    x += colon ? 6 : 12;
  }
  return frame;
}

export function nightClock(start, seconds) {
  if (
    !Number.isSafeInteger(start) ||
    !Number.isInteger(seconds) ||
    seconds < 1 ||
    seconds > 90
  )
    throw Error("Invalid night clock window");
  const frames = [],
    delays = [];
  const end = start + seconds * 1000;
  let t = start;
  while (t < end) {
    const next = Math.min(end, t + 60000 - (t % 60000));
    frames.push(clockFace(t));
    delays.push(next - t);
    t = next;
  }
  return { frames, delays };
}
