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
const indexes = {
  sp500: { cash: "^GSPC", future: "ES=F", label: "S&P" },
  dow: { cash: "^DJI", future: "YM=F", label: "DOW" },
  nasdaq: { cash: "^IXIC", future: "NQ=F", label: "NASDAQ" },
};

export function sessionFor(source, now) {
  const symbol = /^symbol:([A-Z][A-Z0-9.-]{0,11})$/.exec(source)?.[1];
  if (!symbol && !Object.hasOwn(indexes, source)) throw Error("Unknown feed");
  const index = indexes[source];
  const wall = local(now);
  const weekday = new Date(day(wall) * 60000).getUTCDay();
  const minute = wall % 1440;
  const weekdayOpen = weekday >= 1 && weekday <= 5;
  const night =
    !symbol &&
    ((weekday < 5 && minute >= 1080) || (weekdayOpen && minute < 570));
  return {
    symbol: symbol || (night ? index.future : index.cash),
    label: symbol || index.label + (night ? " FUTURES" : ""),
    stock: !!symbol,
    night,
    live: night || (weekdayOpen && minute >= 570 && minute < 960),
    date: night ? tradeDay(wall) : day(wall),
  };
}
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

export function selectSession(data, session, now) {
  const { live, night, stock, label } = session;
  const time = data.meta.regularMarketTime;
  if (
    !Number.isFinite(time) ||
    time > now + 60 ||
    time < now - (live ? 2700 : 4 * 86400)
  )
    throw Error("Stale session");
  const date = live ? session.date : day(local(time));
  const start = night ? -360 : 570,
    end = night ? 570 : 960;
  const base = data.meta.previousClose;
  if (!valid(base)) throw Error("Missing prior close");
  const points = [];
  let price;
  for (const [wall, p] of rows(data, now)) {
    const t = wall - date;
    if (t < start || (night ? t >= end : t > end)) continue;
    points.push([t, 100 * (p / base - 1)]);
    price = p;
  }
  if (!points.length || (live && local(now) - date - points.at(-1)[0] > 45))
    throw Error("No current session prices");
  return {
    time: time * 1000,
    label,
    night,
    start,
    end,
    change: points.at(-1)[1],
    points,
    split: null,
    ...(stock ? { price, pointChange: price - base } : {}),
  };
}
