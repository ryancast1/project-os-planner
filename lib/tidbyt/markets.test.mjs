import { test } from "node:test";
import assert from "node:assert/strict";
import { readMarket } from "../../supabase/functions/tidbyt-nyc-markets/provider.mjs";
import { renderFrames } from "./frames.mjs";
import { renderMarket } from "./renderers/market-renderer.mjs";

const second = 1000;
const now = Date.parse("2026-12-28T19:00:00-05:00");
const chart = (symbol, time, price, previousClose) => ({
  meta: {
    symbol,
    regularMarketTime: time / second,
    regularMarketPrice: price,
    previousClose,
  },
  timestamp: [time / second - 300, time / second],
  indicators: { quote: [{ close: [price - 1, price] }] },
});

test("S&P uses the dated futures session and switches to cash at the next open", async () => {
  const cash = chart("^GSPC", now - 3 * 3600000, 5100, 5000);
  const futures = chart("ES=F", now, 5200, 5000);
  futures.meta.shortName = "S&P 500 Mar 27";
  const dated = chart("ESH27.CME", now, 5050, 5000);
  const data = { "^GSPC": cash, "ES=F": futures, "ESH27.CME": dated };
  const req = async (url) => {
    const symbol = decodeURIComponent(new URL(url).pathname.split("/").pop());
    return Response.json({ chart: { result: [data[symbol]] } });
  };
  const overnight = await readMarket("sp500", req, now);
  assert.equal(overnight.night, true);
  assert.equal(overnight.change.toFixed(2), "1.00");
  await assert.rejects(
    readMarket("sp500", req, now + 3600000),
    /Stale session/,
  );
  const open = Date.parse("2026-12-29T09:35:00-05:00");
  data["^GSPC"] = chart("^GSPC", open, 4950, 5000);
  const regular = await readMarket("sp500", req, open);
  assert.equal(regular.night, false);
  assert.equal(regular.change.toFixed(2), "-1.00");
  assert.equal(regular.points[2][0], regular.split);
  assert.equal(regular.points.length, 4);
  for (const quote of [overnight, regular]) {
    const frame = renderFrames(
      { app: "stocks", settings: { market: "sp500" } },
      { quote },
    )[0];
    assert.deepEqual(
      frame,
      renderMarket({
        ...quote,
        label: quote.night ? "S&P FUT" : "S&P 500",
        points: quote.points.map(([t, r]) => ({ t, r })),
      }),
    );
  }
});

test("Bitcoin uses 64 samples over 24 hours and rejects a stale ticker or a partial day", async () => {
  let time = now;
  let candles = Array.from({ length: 290 }, (_, n) => [
    now / second - (290 - n) * 300,
    0,
    0,
    0,
    60000 + n,
  ]);
  const req = async (url) =>
    Response.json(
      url.endsWith("/ticker")
        ? { price: "61000", time: new Date(time).toISOString() }
        : candles,
    );
  const quote = await readMarket("bitcoin", req, now);
  assert.equal(quote.prices.length, 64);
  assert.equal(quote.prices.at(-1), 61000);
  assert.equal(quote.direction, 1);
  time -= 301000;
  await assert.rejects(readMarket("bitcoin", req, now), /Stale/);
  time = now;
  candles = candles.slice(30);
  await assert.rejects(readMarket("bitcoin", req, now), /Incomplete/);
});
test("no quote means no plotted data and no synthetic prices", async () => {
  for (const row of [
    { app: "stocks", settings: { market: "sp500" } },
    { app: "bitcoin", settings: {} },
  ]) {
    const frame = renderFrames(row, { quote: null })[0];
    assert.equal(frame.length, 6144);
    assert.ok(frame.some(Boolean));
    assert.ok(!frame.slice(25 * 64 * 3).some(Boolean));
  }
  let calls = 0;
  await assert.rejects(
    readMarket("other", () => calls++, now),
    /Unknown/,
  );
  assert.equal(calls, 0);
});
