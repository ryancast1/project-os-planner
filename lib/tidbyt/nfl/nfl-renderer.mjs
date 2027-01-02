const FONT = {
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
  A: "010/101/111/101/101",
  B: "110/101/110/101/110",
  D: "110/101/101/101/110",
  E: "111/100/110/100/111",
  I: "111/010/010/010/111",
  L: "100/100/100/100/111",
  N: "101/111/111/111/101",
  P: "110/101/110/100/100",
  R: "110/101/110/101/101",
  S: "111/100/111/001/111",
  T: "111/010/010/010/010",
  U: "101/101/101/101/111",
  Y: "101/101/010/010/010",
  "%": "101/001/010/100/101",
  "+": "000/010/111/010/000",
  "-": "000/000/111/000/000",
  ".": "0/0/0/0/1",
  " ": "0/0/0/0/0",
};
Object.assign(FONT, {
  C: "111/100/100/100/111",
  F: "111/100/110/100/100",
  G: "111/100/101/101/111",
  H: "101/101/111/101/101",
  J: "001/001/001/101/111",
  K: "101/101/110/101/101",
  M: "101/111/111/101/101",
  O: "111/101/101/101/111",
  Q: "111/101/101/111/001",
  V: "101/101/101/101/010",
  W: "101/101/111/111/101",
  X: "101/101/010/101/101",
  Z: "111/001/010/100/111",
  ":": "0/1/0/1/0",
  "&": "010/101/010/101/011",
  "/": "001/001/010/100/100",
});
const teams = {
  ARI: "#da4969",
  ATL: "#e64755",
  BAL: "#9675ff",
  BUF: "#527dff",
  CAR: "#42b2ed",
  CHI: "#fa873b",
  CIN: "#ff8229",
  CLE: "#ff7733",
  DAL: "#a0bbdf",
  DEN: "#ff8739",
  DET: "#42b9ff",
  GB: "#ffca42",
  HOU: "#df5364",
  IND: "#639cff",
  JAX: "#38c4b9",
  KC: "#ff545d",
  LAC: "#3fbefa",
  LAR: "#ffce45",
  LV: "#bfc6ce",
  MIA: "#47d6ce",
  MIN: "#bb87ff",
  NE: "#a9bde0",
  NO: "#e4c587",
  NYG: "#6c8eff",
  NYJ: "#4dbf89",
  PHI: "#43c2af",
  PIT: "#ffd247",
  SEA: "#a7df47",
  SF: "#ff5d60",
  TB: "#ff5454",
  TEN: "#68bcff",
  WAS: "#e5b146",
};

function rgb(c) {
  if (c.length === 4) c = "#" + [...c.slice(1)].map((v) => v + v).join("");
  return [
    parseInt(c.slice(1, 3), 16),
    parseInt(c.slice(3, 5), 16),
    parseInt(c.slice(5, 7), 16),
  ];
}
export function renderNFL(g) {
  const pixels = new Uint8Array(64 * 32 * 3);
  const width = (s, k = 1) =>
    [...s].reduce(
      (n, c) => n + ((FONT[c] || FONT[" "]).split("/")[0].length + 1) * k,
      0,
    ) - k;
  function rect(x, y, w, h, c) {
    for (let j = y; j < y + h; j++)
      for (let i = x; i < x + w; i++)
        if (i >= 0 && i < 64 && j >= 0 && j < 32)
          pixels.set(rgb(c), (j * 64 + i) * 3);
  }
  function text(s, x, y, c = "#eee", k = 1) {
    for (const ch of String(s).toUpperCase()) {
      const rows = (FONT[ch] || FONT[" "]).split("/");
      rows.forEach((r, j) =>
        [...r].forEach((v, i) => {
          if (v === "1") rect(x + i * k, y + j * k, k, k, c);
        }),
      );
      x += (rows[0].length + 1) * k;
    }
  }
  function center(s, y, c, k = 1) {
    text(s, Math.floor((64 - width(s, k)) / 2), y, c, k);
  }
  const DIGITS = {
    0: "01110/10001/10001/10001/10001/10001/01110",
    1: "00100/01100/00100/00100/00100/00100/01110",
    2: "01110/10001/00001/00010/00100/01000/11111",
    3: "11110/00001/00001/01110/00001/00001/11110",
    4: "00010/00110/01010/10010/11111/00010/00010",
    5: "11111/10000/10000/11110/00001/00001/11110",
    6: "01110/10000/10000/11110/10001/10001/01110",
    7: "11111/00001/00010/00100/01000/01000/01000",
    8: "01110/10001/10001/01110/10001/10001/01110",
    9: "01110/10001/10001/01111/00001/00001/01110",
    ":": "0/0/1/0/1/0/0",
  };
  FONT["&"] = "01100/10010/01100/10101/10010/10010/01101";
  function dw(s) {
    return (
      [...String(s)].reduce(
        (n, c) => n + DIGITS[c].split("/")[0].length + 1,
        0,
      ) - 1
    );
  }
  function digits(s, x, y, c = "#eee") {
    for (const ch of String(s)) {
      const rows = DIGITS[ch].split("/");
      rows.forEach((r, j) =>
        [...r].forEach((v, i) => {
          if (v === "1") rect(x + i, y + j, 1, 1, c);
        }),
      );
      x += rows[0].length + 1;
    }
  }
  function bigDigits(s, x, y) {
    for (const ch of String(s)) {
      const rows = DIGITS[ch].split("/");
      rows.forEach((r, j) =>
        [...r].forEach((v, i) => {
          if (v === "1") rect(x + i * 2, y + j * 2, 2, 2, "#eee");
        }),
      );
      x += (rows[0].length + 1) * 2;
    }
  }
  function field(g, y) {
    const left = 3,
      right = 60,
      w = 57,
      way = g.pos === "away" ? 1 : -1;
    rect(left, y, w + 1, 5, "#205b32");
    rect(left, y, 3, 5, teams[g.away]);
    rect(right - 2, y, 3, 5, teams[g.home]);
    rect(31, y, 1, 5, "#66886c");
    let x = Math.max(
        left + 3,
        Math.min(
          right - 3,
          left + Math.round(((way === 1 ? 100 - g.yard : g.yard) * w) / 100),
        ),
      ),
      c = teams[g[g.pos]];
    // Five-row triangular chevron with a short tail.
    for (let j = 0; j < 5; j++)
      for (let t = 0; t <= 2 - Math.abs(j - 2); t++)
        rect(x + way * t, y + j, 1, 1, c);
    rect(x - 1, y + 2, 1, 1, c);
    rect(x - way * 2, y + 2, 1, 1, c);
  }
  function probabilityRow(g, y) {
    const p = g.winProbability;
    if (!p) return;
    const a = Math.round(p.away * 100) + "%",
      b = Math.round(p.home * 100) + "%";
    text(a, 0, y, teams[g.away]);
    text(b, 64 - width(b), y, teams[g.home]);
    const left = width(a) + 3,
      right = 64 - width(b) - 3,
      w = right - left;
    if (w > 0) {
      const split = Math.round((w * p.away) / (p.away + p.home));
      rect(left, y + 1, split, 3, teams[g.away]);
      rect(left + split, y + 1, w - split, 3, teams[g.home]);
    }
  }
  function draw(g) {
    let a = teams[g.away],
      b = teams[g.home],
      muted = "#aaa",
      clock =
        g.quarter === "OT"
          ? "OT"
          : g.quarter + (["", "ST", "ND", "RD", "TH"][Number(g.quarter)] || ""),
      down =
        g.down +
        (["", "ST", "ND", "RD", "TH"][Number(g.down)] || "") +
        " AND " +
        g.dist,
      loc =
        g.yard <= 50
          ? (g.pos === "away" ? g.home : g.away) + " " + g.yard
          : (g.pos === "away" ? g.away : g.home) + " " + (100 - g.yard);
    rect(0, 0, 64, 32, "#000");
    const hasProbability = Boolean(g.winProbability);
    const scoring = g.state === "td" || g.state === "fg",
      live = g.state === "live" || scoring;
    const state = live
      ? clock
      : g.state === "half"
        ? "HALF"
        : g.state === "pre"
          ? "PRE"
          : "FINAL";
    if (g.state === "pre") {
      text(g.away, 2, g.odds ? 1 : 3, a, 2);
      text(g.home, 62 - width(g.home, 2), g.odds ? 1 : 3, b, 2);
      center("AT", g.odds ? 3 : 5, muted);
      const [time, meridiem] = (g.kickoff || "1:00 PM").split(" ");
      const total = dw(time) + 2 + width(meridiem || "PM");
      const x = Math.floor((64 - total) / 2);
      digits(time, x, g.odds ? 13 : 19);
      text(meridiem || "PM", x + dw(time) + 2, g.odds ? 15 : 21, muted);
      if (g.odds) {
        center(g.odds.spread, 21, muted);
        text(g.odds.away, 2, 27, a);
        text(g.odds.home, 62 - width(g.odds.home), 27, b);
      }
      return;
    }
    text(g.away, 2, 1, a);
    text(g.home, 62 - width(g.home), 1, b);
    if (live) center(state, 1, muted);
    if (!live) {
      // Give the full-height scores their own rows between the header and probability bar.
      if (g.state === "half") {
        center("HALFTIME", 1, muted);
        if (hasProbability) probabilityRow(g, 27);
      } else center("FINAL", 24, muted);
      bigDigits(g.as, 2, 9);
      bigDigits(g.hs, 62 - dw(g.hs) * 2, 9);
      return;
    }
    digits(g.as, 2, hasProbability ? 7 : 8);
    digits(g.hs, 62 - dw(g.hs), hasProbability ? 7 : 8);
    digits(g.clock, Math.floor((64 - dw(g.clock)) / 2), hasProbability ? 7 : 8);
    if (scoring) {
      center(
        g.state === "td" ? "TOUCHDOWN" : "FIELD GOAL",
        22,
        teams[g[g.pos]],
      );
      return;
    }
    if (!g.fieldKnown) {
      center("NO FIELD DATA", hasProbability ? 19 : 24, muted);
      if (hasProbability) probabilityRow(g, 27);
      return;
    }
    const details = (y) => {
      text(down, 2, y, "#fff");
      text(loc, 62 - width(loc), y, muted);
    };
    if (g.layout === "big") {
      details(21);
      rect(g.pos === "away" ? 2 : 59, 29, 3, 1, teams[g[g.pos]]);
      return;
    }
    if (hasProbability) {
      details(15);
      field(g, 21);
      probabilityRow(g, 27);
    } else if (g.layout === "drive") {
      field(g, 17);
      details(24);
    } else {
      details(18);
      field(g, 26);
    }
  }

  draw(g);
  return pixels;
}
export function normalize(e) {
  const c = e.competitions[0],
    a = c.competitors.find((x) => x.homeAway === "away"),
    h = c.competitors.find((x) => x.homeAway === "home"),
    s = c.situation || {},
    status = e.status || {},
    type = status.type || {};
  const map = (t) => ({ WSH: "WAS", LVR: "LV", JAC: "JAX" })[t] || t;
  const pos = String(s.possession) === String(h.id) ? "home" : "away";
  const possessionKnown = [String(h.id), String(a.id)].includes(
    String(s.possession),
  );
  const raw = s.yardLine;
  const yard = Number.isFinite(s.yardsToEndzone)
    ? s.yardsToEndzone
    : Number.isFinite(raw) && raw >= 0 && raw <= 100 && possessionKnown
      ? pos === "home"
        ? 100 - raw
        : raw
      : null;
  const clock = (status.displayClock || "0:00").replace(/^0(?=\d)/, "");
  const kickoff = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  })
    .format(new Date(e.date))
    .replace(/\s+/g, " ");
  const p = s.lastPlay?.probability;
  const wp =
    p &&
    Number.isFinite(p.awayWinPercentage) &&
    Number.isFinite(p.homeWinPercentage) &&
    p.awayWinPercentage >= 0 &&
    p.homeWinPercentage >= 0 &&
    p.awayWinPercentage <= 1 &&
    p.homeWinPercentage <= 1 &&
    p.awayWinPercentage + p.homeWinPercentage > 0
      ? {
          away: p.awayWinPercentage,
          home: p.homeWinPercentage,
          tie: p.tiePercentage ?? 0,
        }
      : null;
  return {
    winProbability: type.state === "in" ? wp : null,
    odds: type.state === "pre" ? extractOdds(c.odds?.[0], true) : null,
    kickoff,
    layout: "field",
    away: map(a.team.abbreviation),
    home: map(h.team.abbreviation),
    as: Number(a.score || 0),
    hs: Number(h.score || 0),
    quarter: status.period > 4 ? "OT" : String(Math.max(1, status.period || 1)),
    clock,
    pos,
    down: Number(s.down || 1),
    dist: Number(s.distance ?? 10),
    yard: yard ?? 50,
    fieldKnown:
      possessionKnown &&
      Number.isInteger(s.down) &&
      s.down >= 1 &&
      s.down <= 4 &&
      Number.isFinite(s.distance) &&
      s.distance >= 0 &&
      yard !== null &&
      yard >= 0 &&
      yard <= 100,
    state:
      type.completed || type.state === "post"
        ? "final"
        : type.state === "pre"
          ? "pre"
          : type.description === "Halftime"
            ? "half"
            : "live",
  };
}

export function extractOdds(o, pregame) {
  if (!o) return null;
  const signed = (v) => {
    const n = Number(v);
    return v != null && v !== "" && Number.isFinite(n) && Math.abs(n) >= 100
      ? (n > 0 ? "+" : "") + n
      : null;
  };
  const map = (t) => ({ WSH: "WAS", LVR: "LV", JAC: "JAX" })[t] || t;
  let a, b, spread;
  if (pregame) {
    a = signed(o.moneyline?.away?.close?.odds);
    b = signed(o.moneyline?.home?.close?.odds);
    spread = o.details;
  } else {
    const ac = o.awayTeamOdds?.current,
      hc = o.homeTeamOdds?.current;
    if (!ac || !hc) return null;
    const line = (v) => v?.pointSpread?.american,
      ml = (v) => v?.moneyLine?.american;

    a = signed(ml(ac));
    b = signed(ml(hc));
    const fav =
      Number(line(ac)) < 0 ? "away" : Number(line(hc)) < 0 ? "home" : null;
    const team = fav === "away" ? o.awayAbbr : o.homeAbbr;
    spread =
      fav && team
        ? team + " " + line(fav === "away" ? ac : hc)
        : Number(line(ac)) === 0
          ? "PK"
          : null;
  }
  if (!a || !b) return null;
  if (
    typeof spread !== "string" ||
    !/^(?:[A-Z]{2,4} [+-]?\d+(?:\.\d+)?|PK|EVEN)$/i.test(spread)
  )
    spread = "";
  return {
    away: a,
    home: b,
    spread: spread.toUpperCase().split(" ").map(map).join(" "),
  };
}
