import { loadWeather } from "./weather-travel.mjs";

async function treasuryChart(range, interval) {
  for (const host of ["query1.finance.yahoo.com", "query2.finance.yahoo.com"]) {
    try {
      const url =
        "https://" +
        host +
        "/v8/finance/chart/%5ETNX?range=" +
        range +
        "&interval=" +
        interval;
      const r = await fetch(url, {
        redirect: "error",
        headers: { "User-Agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(6000),
      });
      if (!r.ok) continue;
      const { meta, indicators } = (await r.json()).chart.result[0];
      const values = indicators.quote[0].close.filter(Number.isFinite);
      if (meta.symbol === "^TNX" && values.length && values.length <= 512)
        return { meta, values };
    } catch {
      /* Allow one alternate host. */
    }
  }
  throw Error("Treasury unavailable");
}

export async function readFeed({ source, trips }, now = Date.now()) {
  if (source === "treasury") {
    const [day, year] = await Promise.all([
      treasuryChart("1d", "5m"),
      treasuryChart("1y", "1d"),
    ]);
    const {
      regularMarketPrice: rate,
      chartPreviousClose: prior,
      regularMarketTime,
    } = day.meta;
    const time = regularMarketTime * 1000;
    if (
      ![time, rate, prior].every(Number.isFinite) ||
      time > now + 60000 ||
      time < now - 4 * 86400000
    )
      throw Error("Missing or expired Treasury quote");
    return { rate, prior, day: day.values, year: year.values, time };
  }
  if (source === "weather") {
    const { chart } = await loadWeather({ trips }, 1, now);
    if (chart.time * 1000 < now - 3600000 || chart.time * 1000 > now + 900000)
      throw Error("Stale conditions");
    return { time: chart.time * 1000, chart };
  }
  if (source === "forecast") {
    const { days } = await loadWeather({ trips }, 7, now);
    return {
      time: now,
      days: days.map(({ date, day, low, high }) => ({
        date,
        day,
        low: Math.round(low),
        high: Math.round(high),
      })),
    };
  }
  throw Error("Unsupported source");
}
