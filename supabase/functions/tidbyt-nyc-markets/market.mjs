// Times are New York wall-clock minutes, so the session survives DST weekends.
const fmt = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
});
function local(t) {
  const [m, d, y, h, i] = fmt
    .format(t * 1000)
    .match(/\d+/g)
    .map(Number);
  return Date.UTC(y, m - 1, d) / 60000 + h * 60 + i;
}
const day = (t) => Math.floor(t / 1440) * 1440;
const tradeDay = (t) => day(t + 360);
const valid = (p) => Number.isFinite(p) && p > 0;
export const sp500 = {
  cash: "^GSPC",
  future: "ES=F",
  label: "S&P 500",
  night: "FUT",
};
export function contract(meta) {
  const m = meta.shortName?.match(/(Mar|Jun|Sep|Dec) (\d\d)$/);
  if (!m || meta.symbol !== "ES=F") return meta.symbol;
  return (
    "ES" + { Mar: "H", Jun: "M", Sep: "U", Dec: "Z" }[m[1]] + m[2] + ".CME"
  );
}
function rows({ meta, timestamp, indicators }, now) {
  const list = [];
  const closes = indicators.quote[0].close;
  timestamp.forEach((t, i) => {
    if (t <= now && valid(closes[i])) list.push([local(t), closes[i]]);
  });
  if (!list.length) throw Error("Missing intraday history");
  const quote = local(meta.regularMarketTime);
  const last = list.at(-1)[0];
  if (
    valid(meta.regularMarketPrice) &&
    meta.regularMarketTime <= now + 60 &&
    quote >= last &&
    quote - last <= 60
  ) {
    if (quote === last) list.pop();
    list.push([quote, meta.regularMarketPrice]);
  }
  return list;
}
export function selectSession(
  cash,
  future,
  now = Date.now() / 1000,
  config = sp500,
) {
  const c = rows(cash, now).filter(([t]) => t % 1440 >= 570 && t % 1440 < 1080);
  const f = future
    ? rows(future, now).filter(([t]) => t % 1440 < 1020 || t % 1440 >= 1080)
    : [];
  if (!c.length) throw Error("Missing regular session");
  const cd = day(c.at(-1)[0]),
    fd = f.length ? tradeDay(f.at(-1)[0]) : -Infinity;
  const night = fd > cd;
  const date = night ? fd : cd;
  const open = date + 570;
  const points = [];
  function add(t, p, base) {
    if (!valid(base)) throw Error("Missing previous close");
    points.push({ t, p, r: 100 * (p / base - 1) });
  }
  if (fd === date) {
    const base = future.meta.previousClose;
    for (const [t, p] of f) {
      if (t >= date - 360 && t < (night ? date + 1020 : open)) add(t, p, base);
    }
  }
  const boundary = points.length;
  if (!night) {
    const base = cash.meta.previousClose;
    for (const [t, p] of c)
      if (t >= open) add(Math.min(t, date + 960), p, base);
  }
  if (!points.length) throw Error("No session prices");
  const last = points.at(-1);
  return {
    label: night ? config.night : config.label,
    price: last.p,
    change: last.r,
    points,
    split: !night && boundary ? open : null,
    overnight: boundary,
    night,
  };
}
