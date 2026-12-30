import { selectBitcoin } from "./bitcoin.mjs";
import { contract, selectSession, sessionFor } from "./market.mjs";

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
  const session =
    source === "oil"
      ? { symbol: "CL=F", night: true }
      : sessionFor(source, now / 1000);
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
              (source === "oil" ? "?range=1d" : "?range=5d") +
              "&interval=5m&includePrePost=" +
              session.night,
          )
        ).chart?.result?.[0];
        if (
          data?.meta?.symbol === symbol &&
          (source === "oil" ? data.meta.regularMarketPrice > 0 : data.timestamp?.length) &&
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
  const front = await chart(session.symbol);
  if (source === "oil") {
    const {
      regularMarketPrice: price,
      previousClose: prior,
      regularMarketTime,
    } = front.meta;
    const time = regularMarketTime * 1000;
    // Allow the trading break and Friday close, but never carry stale quotes into Monday.
    const wall = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      hourCycle: "h23",
      weekday: "short",
      hour: "numeric",
    }).formatToParts(now);
    const field = (key) => wall.find((p) => p.type === key)?.value;
    const hour = Number(field("hour"));
    const closed = hour === 17 || (field("weekday") === "Fri" && hour >= 17);
    if (
      ![price, prior, time].every(Number.isFinite) ||
      price <= 0 ||
      prior <= 0 ||
      time > now + 60000 ||
      time < now - (closed ? 8 * 3600000 : 90 * 60000)
    )
      throw Error("Missing or stale WTI quote");
    return { time, price, prior };
  }
  const symbol = contract(front.meta);
  if (session.night && /^ES[HMUZ]\d{2}\.CME$/.test(symbol)) {
    try {
      const dated = await chart(symbol);
      if (dated.meta.regularMarketTime >= front.meta.regularMarketTime - 900)
        return selectSession(dated, session, now / 1000);
    } catch {
      /* Fall back to the continuous contract at rollover. */
    }
  }
  return selectSession(front, session, now / 1000);
}
