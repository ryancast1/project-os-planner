import { selectBitcoin } from "./bitcoin.mjs";
import { contract, selectSession, sessionFor } from "./market.mjs";

export async function readMarket(source, request = fetch, now = Date.now()) {
  try {
    return await quote(source, request, now);
  } catch (error) {
    if (source !== "sp500") throw error;
    // A scheduled futures open can be a holiday. Keep the cash chart's
    // original label, session and timestamp until the new contract trades.
    return quote(source, request, now, true);
  }
}

async function quote(source, request, now, closing = false) {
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
      : closing
        ? { symbol: "^GSPC", label: "S&P", night: false, live: false }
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
          (source === "oil"
            ? data.meta.regularMarketPrice > 0
            : data.timestamp?.length) &&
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
    // A closing tick can still be the latest trade after a long weekend.
    const wall = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      hourCycle: "h23",
      minute: "numeric",
      weekday: "short",
      hour: "numeric",
    });
    const trade = wall.formatToParts(time);
    const minute =
      Number(trade.find((p) => p.type === "hour").value) * 60 +
      Number(trade.find((p) => p.type === "minute").value);
    const atClose = [17 * 60, 13 * 60 + 30].some(
      (end) => minute >= end - 1 && minute <= end,
    );
    const current = wall.formatToParts(now);
    const field = (key) => current.find((p) => p.type === key)?.value;
    const hour = Number(field("hour"));
    const closed = hour === 17 || (field("weekday") === "Fri" && hour >= 17);
    if (
      ![price, prior, time].every(Number.isFinite) ||
      price <= 0 ||
      prior <= 0 ||
      time > now + 60000 ||
      time < now - (atClose ? 4 * 86400000 : closed ? 8 * 3600000 : 90 * 60000)
    )
      throw Error("Missing or stale WTI quote");
    return { time, price, prior };
  }
  if (closing) {
    const cash = selectSession(front, session, now / 1000);
    const end = cash.points.at(-1)[0];
    if (end !== 960 && (end !== 780 || now - cash.time < 3600000))
      throw Error("Missing completed session");
    return cash;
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
