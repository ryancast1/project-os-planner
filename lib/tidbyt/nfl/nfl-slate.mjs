import { FONT } from "./nfl-palette.mjs";

const zone = "America/New_York";
const dateET = new Intl.DateTimeFormat("en-CA", {
  timeZone: zone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const weekday = new Intl.DateTimeFormat("en-US", {
  timeZone: zone,
  weekday: "short",
});
const kickoff = new Intl.DateTimeFormat("en-US", {
  timeZone: zone,
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});
const state = (event) => event.status?.type?.state;
const upcoming = (event) =>
  state(event) === "pre" &&
  !/CANCEL|POSTPON/.test(event.status.type.name || "");
const active = (event) => state(event) === "in";
const usable = (event) =>
  event.competitions?.[0]?.competitors?.length === 2 &&
  Number.isFinite(Date.parse(event.date));
const sortByTime = (a, b) =>
  Date.parse(a.date) - Date.parse(b.date) ||
  String(a.id).localeCompare(String(b.id));

// ESPN's default weekly scoreboard can still be last week's on Tuesday.
export async function getBoard(get, now = new Date()) {
  const board = await get("scoreboard");
  if (board.events.some((e) => active(e) || upcoming(e))) return board;
  const finished = board.events.filter(usable).sort(sortByTime).at(-1);
  if (
    !finished ||
    dateET.format(new Date(finished.date)) === dateET.format(now)
  )
    return board;
  const calendar = board.leagues?.[0]?.calendar ?? [];
  const weeks = calendar.flatMap((s) =>
    (s.entries ?? []).map((w) => ({ type: +s.value, week: +w.value })),
  );
  const at = weeks.findIndex(
    (w) => w.type === +board.season?.type && w.week === +board.week?.number,
  );
  const next = at >= 0 ? weeks[at + 1] : null;
  if (
    !next ||
    ![1, 2, 3].includes(next.type) ||
    !(next.week > 0) ||
    !board.season?.year
  )
    return board;
  return await get(
    "scoreboard?dates=" +
      board.season.year +
      "&seasontype=" +
      next.type +
      "&week=" +
      next.week +
      "&limit=50",
  );
}

export function gamesForWeek(board) {
  return board.events
    .filter(
      (e) =>
        usable(e) &&
        /^\d{1,12}$/.test(e.id) &&
        !/CANCEL|POSTPON/.test(e.status?.type?.name || "") &&
        (active(e) || upcoming(e) || state(e) === "post"),
    )
    .sort(sortByTime);
}

export function gameOptions(board) {
  return gamesForWeek(board).map((e) => {
    const date = new Date(e.date);
    const { away, home } = box(e);
    const status = active(e)
      ? "Live"
      : upcoming(e)
        ? kickoff.format(date) + " ET"
        : "Final";
    return {
      id: String(e.id),
      label:
        weekday.format(date) + " · " + away + " @ " + home + " · " + status,
    };
  });
}

// Game IDs expire naturally when the provider advances to the next week.
export function plan(games, game, now = new Date()) {
  const today = games.filter(
    (e) => dateET.format(new Date(e.date)) === dateET.format(now),
  );
  const selected = games.find((e) => String(e.id) === game);
  const live = games.filter(active);
  if (selected && (live.length || today.includes(selected)))
    return { mode: "featured", pages: [[selected]] };
  if (live.length) return { mode: "live", pages: live.map((e) => [e]) };
  if (
    today.length === 1 ||
    (today.length && ["Mon", "Thu"].includes(weekday.format(now)))
  )
    return { mode: "featured", pages: today.map((e) => [e]) };
  const count = Math.ceil(games.length / 4);
  return {
    mode: "slate",
    pages: Array.from({ length: count }, (_, i) =>
      games.slice(
        Math.ceil((i * games.length) / count),
        Math.ceil(((i + 1) * games.length) / count),
      ),
    ),
  };
}

const alias = (t) => ({ WSH: "WAS", LVR: "LV", JAC: "JAX" })[t] || t;
function numeric(x) {
  if (typeof x === "number" && Number.isFinite(x)) return x;
  return typeof x === "string" && /^[+-]?\d+(\.\d+)?$/.test(x.trim())
    ? Number(x)
    : null;
}
export function box(event) {
  const comp = event.competitions[0];
  const side = (k) =>
    alias(comp.competitors.find((c) => c.homeAway === k)?.team?.abbreviation) ||
    "TBD";
  const away = side("away"),
    home = side("home"),
    o = comp.odds?.[0];
  if (state(event) === "post" || event.status?.type?.completed) {
    const score = (k) => {
      const v = comp.competitors.find((c) => c.homeAway === k)?.score;
      return numeric(v?.displayValue ?? v?.value ?? v);
    };
    const a = score("away"),
      h = score("home");
    return {
      away,
      home,
      final: true,
      as: String(a ?? "--"),
      hs: String(h ?? "--"),
      winner:
        a === null || h === null || a === h ? null : a > h ? "away" : "home",
    };
  }
  const a = numeric(o?.pointSpread?.away?.close?.line);
  const h = numeric(o?.pointSpread?.home?.close?.line);
  let line = a ?? (h === null ? null : -h);
  if (line === null) {
    const info = String(o?.details ?? "")
      .trim()
      .toUpperCase();
    const m = info.match(/^([A-Z]{2,4})\s+([+-]?\d+(?:\.\d+)?)$/);
    if (m && [away, home].includes(alias(m[1])))
      line = (alias(m[1]) === away ? 1 : -1) * Number(m[2]);
    else if (/^(PK|EVEN|PICK|PICK'EM)$/.test(info)) line = 0;
    else if (numeric(o?.spread) !== null) line = -numeric(o.spread);
  }
  const spread = line == null ? "--" : line === 0 ? "PK" : "-" + Math.abs(line);
  const time =
    comp.timeValid === false
      ? "TBD"
      : kickoff.format(new Date(event.date)).split(/\s/)[0];
  return {
    away,
    home,
    time,
    spread,
    favorite: line < 0 ? "away" : line > 0 ? "home" : null,
  };
}

const font = {
  ...FONT,
  M: "10001/11011/10101/10001/10001",
  N: "10001/11001/10101/10011/10001",
  W: "10001/10001/10101/11011/10001",
  B: "11110/10001/11110/10001/11110",
  D: "1110/1001/1001/1001/1110",
  G: "0111/1000/1011/1001/0111",
};
const oddsFont = { ...FONT, "-": "00/00/11/00/00" };
const slim = { ...FONT, 1: "1/1/1/1/1", "-": "00/00/11/00/00" };
const mint = [67, 249, 183],
  gray = [162, 182, 207],
  gold = [255, 197, 106];
const width = (s, f) =>
  [...s].reduce((n, c) => n + (f[c] || f[" "]).indexOf("/") + 1, -1);

export function renderBoxes(games) {
  const pixels = new Uint8Array(64 * 32 * 3);
  const divider = [64, 64, 64]; // Match the dashboard rules.
  for (let y = 0; y < 32; y++) pixels.set(divider, 3 * (y * 64 + 32));
  for (let x = 0; x < 64; x++) pixels.set(divider, 3 * (16 * 64 + x));
  games.forEach(
    ({ away, home, time, spread, favorite, final, as, hs, winner }, i) => {
      const x = (i % 2) * 33,
        y = i < 2 ? 0 : 17;
      // Keep one black column on each side of the vertical divider.
      const teamWidth = x === 0 ? 14 : 13;
      function right(s, edge, top, c, f, max) {
        if (width(s, f) > max) f = FONT;
        if (width(s, f) > max) f = slim;
        if (width(s, f) > max) f = { ...slim, "-": "0/0/1/0/0" };
        if (width(s, f) > max) s = "--";
        let left = x + edge + 1 - width(s, f);
        for (const ch of s) {
          const rows = (f[ch] || f[" "]).split("/");
          rows.forEach((row, j) =>
            [...row].forEach((b, k) => {
              if (b === "1") pixels.set(c, 3 * ((y + top + j) * 64 + left + k));
            }),
          );
          left += rows[0].length + 1;
        }
      }
      if (final) {
        const a = winner === "away" ? mint : gray,
          h = winner === "home" ? mint : gray;
        right(away, 13, 1, a, font, teamWidth);
        right(home, 13, 9, h, font, teamWidth);
        right("F", 20, 5, [112, 137, 164], FONT, 3);
        right(as, 30, 1, a, FONT, 9);
        right(hs, 30, 9, h, FONT, 9);
        return;
      }
      right(away, 13, 1, favorite === "away" ? mint : gray, font, teamWidth);
      right(home, 13, 9, favorite === "home" ? mint : gray, font, teamWidth);
      right(time, 30, favorite === "away" ? 9 : 1, gold, FONT, 16);
      right(
        spread,
        30,
        favorite === "away" ? 1 : 9,
        favorite ? mint : gray,
        oddsFont,
        16,
      );
    },
  );
  return pixels;
}
