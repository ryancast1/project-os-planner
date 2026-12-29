import { selectBitcoin } from "./bitcoin.mjs";
import { contract, selectSession, sp500 } from "./market.mjs";

export async function readMarket(source, request = fetch, now = Date.now()) {
  const deadline = AbortSignal.timeout(15000);
  async function read(url) {
    const response = await request(url, {
      headers: { "User-Agent": "Mozilla/5.0" },
      redirect: "error",
      signal: AbortSignal.any([deadline, AbortSignal.timeout(5000)]),
    });
    if (!response.ok) throw Error("Market request failed");
    return response.json();
  }
  if (source === "bitcoin") {
    const base = "https://api.exchange.coinbase.com/products/BTC-USD";
    const params = new URLSearchParams({
      start: new Date(now - 87000000).toISOString(),
      end: new Date(now).toISOString(),
      granularity: "300",
    });
    const [candles, ticker] = await Promise.all([
      read(base + "/candles?" + params),
      read(base + "/ticker"),
    ]);
    const time = Date.parse(ticker.time);
    if (!Number.isFinite(time) || time > now + 60000 || time < now - 300000)
      throw Error("Stale trade");
    return { time, ...selectBitcoin(candles, ticker, now) };
  }
  if (source !== "sp500") throw Error("Unknown feed");
  async function chart(symbol) {
    for (const host of [
      "query1.finance.yahoo.com",
      "query2.finance.yahoo.com",
    ]) {
      try {
        const data = (
          await read(
            "https://" +
              host +
              "/v8/finance/chart/" +
              encodeURIComponent(symbol) +
              "?range=5d&interval=5m&includePrePost=true",
          )
        ).chart?.result?.[0];
        if (
          data?.timestamp?.length &&
          data.meta.symbol === symbol &&
          data.meta.previousClose > 0 &&
          data.meta.regularMarketTime > 0
        )
          return data;
      } catch {
        /* Retry once using the provider's alternate host. */
      }
    }
    throw Error("Market data unavailable");
  }
  const [cash, front] = await Promise.all([
    chart(sp500.cash),
    chart(sp500.future),
  ]);
  const symbol = contract(front.meta);
  const dated = /^ES[HMUZ]\d{2}\.CME$/.test(symbol)
    ? await chart(symbol).catch(() => null)
    : null;
  const future =
    dated && dated.meta.regularMarketTime >= front.meta.regularMarketTime - 900
      ? dated
      : front;
  const market = selectSession(cash, future, now / 1000);
  const time = (market.night ? future : cash).meta.regularMarketTime * 1000;
  // Allow the last close over a weekend or between cash and futures.
  // A provider repeating an old quote during trading must not keep it alive.
  const wall = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hourCycle: "h23",
    hour: "numeric",
  }).formatToParts(now);
  const field = (key) => wall.find((p) => p.type === key)?.value;
  const weekday = field("weekday"),
    hour = Number(field("hour"));
  const closed =
    weekday === "Sat" ||
    (weekday === "Sun" && hour < 18) ||
    (weekday === "Fri" && hour >= 16) ||
    (hour >= 16 && hour < 18);
  const maxAge = closed ? 3 * 86400000 : 45 * 60000;
  if (!Number.isFinite(time) || time > now + 60000 || time < now - maxAge)
    throw Error("Stale session");
  // The renderer needs only the times and moves. Keep the original precision.
  return {
    time,
    label: market.label,
    night: market.night,
    change: market.change,
    split: market.split,
    points: market.points.map(({ t, r }) => [t, r]),
  };
}
