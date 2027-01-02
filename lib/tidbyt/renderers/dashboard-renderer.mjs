import { big, small, clock } from "./elapsed-renderer.mjs";
const white = [240, 240, 240],
  rule = [64, 64, 64],
  warm = [240, 144, 64],
  cool = [64, 144, 240],
  aqua = [64, 240, 240],
  lime = [144, 240, 64];
const f = {
  ...big,
  "°": "11/11/00/00/00/00/00",
  "-": "000/000/000/111/000/000/000",
};
const s = { ...small, "°": "11/11/00/00/00", "-": "000/000/111/000/000" };
const fmt = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});
export function sequence(stats, temps, now, seconds = 15) {
  if (
    ![stats.hits, stats.pulls, stats.weedNext, stats.trichNext].every(
      Number.isSafeInteger,
    )
  )
    throw Error("Invalid counts");
  return Array.from({ length: Math.min(seconds, 15) }, (_, i) => {
    const at = now + i * 1000,
      p = new Uint8Array(64 * 32 * 3);
    const put = (x, y, c) => {
      if (x >= 0 && x < 64 && y >= 0 && y < 32) p.set(c, 3 * (64 * y + x));
    };
    const width = (v, font) =>
      [...v].reduce((a, c) => a + font[c].indexOf("/") + 1, -1);
    function draw(v, l, r, y, c, k = 1) {
      v = String(v);
      let font = f;
      if (width(v, font) * k > r - l) k = 1;
      if (width(v, font) > r - l) font = s;
      if (width(v, font) > r - l) throw Error("Text overflow");
      let x = l + Math.floor((r - l - width(v, font) * k) / 2);
      for (const ch of v) {
        const rows = font[ch].split("/");
        rows.forEach((row, j) =>
          [...row].forEach((v, u) => {
            if (v === "1")
              for (let a = 0; a < k; a++)
                for (let b = 0; b < k; b++)
                  put(x + u * k + a, y + j * k + b, c);
          }),
        );
        x += (rows[0].length + 1) * k;
      }
    }
    // top: clock / indoor / outdoor. Bottom: timer + hits / T2.
    for (let x = 0; x < 64; x++) put(x, 14, rule);
    for (const x of [20, 44]) for (let y = 1; y < 13; y++) put(x, y, rule);
    for (let y = 16; y < 32; y++) put(47, y, rule);
    const time = fmt
      .formatToParts(at)
      .filter((p) => p.type === "hour" || p.type === "minute")
      .map((p) => p.value)
      .join(":");
    draw(time, 0, 20, 4, white);
    draw(temps.inside.toFixed(1) + "°", 21, 44, 4, warm);
    draw(Math.round(temps.outside) + "°", 45, 64, 4, cool);
    const elapsed =
      stats.lastMs === null
        ? "--"
        : clock(Math.max(0, Math.floor((at - stats.lastMs) / 1000)) + 6);
    draw(elapsed, 1, 35, 19, white);
    draw(at >= stats.weedNext ? 0 : stats.hits, 36, 47, 19, lime);
    draw(at >= stats.trichNext ? 0 : stats.pulls, 48, 64, 19, aqua);
    return p;
  });
}
