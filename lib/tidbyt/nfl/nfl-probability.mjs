import { FONT, teams } from "./nfl-palette.mjs";

const competitors = (e) => e.competitions?.[0]?.competitors ?? [];
const state = (e) => e.status?.type?.state;
export function pick(events) {
  const games = events
    .filter((e) => competitors(e).length === 2 && /^\d+$/.test(e.id))
    .sort(
      (a, b) =>
        Date.parse(a.date) - Date.parse(b.date) ||
        String(a.id).localeCompare(String(b.id)),
    );
  const live = games.filter((e) => state(e) === "in");
  return (
    live.find((e) =>
      competitors(e).some((c) => c.team.abbreviation === "NYG"),
    ) ??
    live[0] ??
    games.filter((e) => state(e) === "post" && e.status.type.completed).at(-1)
  );
}
function elapsed(period, clock, ot) {
  const match = /^(\d{1,2}):([0-5]\d)$/.exec(clock);
  if (!match || !Number.isSafeInteger(period) || period < 1 || period > 20) return null;
  const left = Number(match[1]) * 60 + Number(match[2]);
  if (left > (period > 4 ? ot : 900)) return null;
  return Math.min(4, period) * 900 + Math.max(0, period - 4) * ot - left;
}

export function series(event, summary) {
  const ot = event.season?.type === 3 ? 900 : 600;
  const status = summary.header?.competitions?.[0]?.status ?? event.status;
  const period = Math.max(1, status.period || 1);
  if (!Number.isSafeInteger(period) || period > 20) throw Error("Invalid period");
  const duration = 3600 + Math.max(0, period - 4) * ot;
  const times = new Map();
  for (const drive of [
    ...(summary.drives?.previous ?? []),
    summary.drives?.current,
  ]) {
    for (const play of drive?.plays ?? []) {
      const t = elapsed(play.period?.number, play.clock?.displayValue, ot);
      if (t != null) times.set(String(play.id), t);
    }
  }
  const history = summary.winprobability ?? [];
  const points = [];
  const now = elapsed(period, status.displayClock, ot);
  for (const [i, w] of history.entries()) {
    if (!Number.isFinite(w.homeWinPercentage)) continue;
    const t =
      times.get(String(w.playId)) ??
      (i === 0 && history.length > 1
        ? 0
        : i === history.length - 1
          ? now
          : null);
    if (t == null || t > duration) continue;
    const home = w.homeWinPercentage;
    const away = w.awayWinPercentage ?? 1 - home - (w.tiePercentage ?? 0);
    if (Number.isFinite(away) && away >= -1e-6 && away <= 1 && home >= 0 && home <= 1)
      points.push({
        t: Math.max(t, points.at(-1)?.t ?? 0),
        away: Math.max(0, away),
        home,
      });
  }
  const side = (name) => competitors(event).find((c) => c.homeAway === name);
  const a = side("away"),
    h = side("home");
  if (!points.length || !a || !h) throw Error("Waiting for play probabilities");
  const final = status.type?.completed === true;
  if (final && Number.isFinite(+a.score) && Number.isFinite(+h.score)) {
    points.push({
      t: period > 4 ? (now ?? points.at(-1).t) : duration,
      away: +(Number(a.score) > Number(h.score)),
      home: +(Number(h.score) > Number(a.score)),
    });
  }
  return {
    points,
    duration,
    final,
    away: a.team.abbreviation,
    home: h.team.abbreviation,
  };
}

const rgb = (hex) =>
  hex
    .slice(1)
    .match(/../g)
    .map((x) => parseInt(x, 16));
export function render({ points, away, home, duration, final }) {
  const pixels = new Uint8Array(64 * 32 * 3);
  const dot = (x, y, c) => pixels.set(c, 3 * (64 * y + x));
  const paint = (s, x, y, c) => {
    for (const ch of s) {
      const rows = (FONT[ch] ?? FONT[" "]).split("/");
      rows.forEach((row, j) =>
        [...row].forEach((v, i) => {
          if (v === "1") dot(x + i, y + j, c);
        }),
      );
      x += rows[0].length + 1;
    }
  };
  const A = rgb(teams[away] ?? "#6abaff"),
    H = rgb(teams[home] ?? "#ffaf45");
  const last = points.at(-1);
  const ap = Math.round(last.away * 100),
    hp =
      Math.abs(last.away + last.home - 1) < 1e-6
        ? 100 - ap
        : Math.round(last.home * 100);
  const xAt = (t) => Math.round((t / duration) * 63);
  const mid = 16,
    white = [255, 255, 255];
  // Anchor 50% to a single row and use both edges of the 32-pixel panel.
  const yAt = (p) => mid - Math.round((p - 0.5) * (p >= 0.5 ? 32 : 30));
  const dim = (c) => c.map((v) => Math.round(v * 0.23));
  const path = [];
  let x0 = xAt(points[0].t),
    y0 = yAt(points[0].away);
  for (const pt of points) {
    const x1 = xAt(pt.t),
      y1 = yAt(pt.away);
    const n = Math.max(1, x1 - x0, Math.abs(y1 - y0));
    for (let i = 1; i <= n; i++) {
      const x = Math.round(x0 + ((x1 - x0) * i) / n),
        y = Math.round(y0 + ((y1 - y0) * i) / n);
      const c = y < mid ? A : y > mid ? H : [178, 185, 195];
      path.push([x, y, c]);
      for (let j = Math.min(mid, y); j <= Math.max(mid, y); j++)
        dot(x, j, dim(c));
    }
    x0 = x1;
    y0 = y1;
  }
  for (let t = 900; t < duration; t += 900)
    for (let y = 1; y < 32; y += 2) dot(xAt(t), y, [43, 50, 62]);
  for (let x = 0; x < 64; x += 2) dot(x, mid, [85, 89, 101]);
  for (const [x, y, c] of path) dot(x, y, c);
  function label(s, y, c, showFinal) {
    const width = [...s].reduce(
      (w, ch) => w + (FONT[ch] ?? FONT[" "]).indexOf("/") + 1,
      -1,
    );
    const box = width + 2 + (showFinal ? 5 : 0);
    const hits = (x, py, start) =>
      x >= start && x < start + box && py >= y - 1 && py <= y + 5;
    // Keep labels left unless the early curve needs the space. If both
    // corners are busy, mask history on the left but never the latest dot.
    const right = 64 - box;
    const overlaps = (start) => path.some(([x, py]) => hits(x, py, start));
    const start =
      hits(x0, y0, 0) || (overlaps(0) && !overlaps(right)) ? right : 0;
    for (let j = y - 1; j <= y + 5; j++)
      pixels.fill(0, 3 * (64 * j + start), 3 * (64 * j + start + box));
    paint(s, start + 1, y, c);
    if (showFinal) paint("F", start + width + 3, y, [150, 155, 169]);
  }
  label(away + " " + ap + "%", 1, A, final && ap <= hp);
  label(home + " " + hp + "%", 26, H, final && hp < ap);
  dot(x0, y0, white);
  return pixels;
}
