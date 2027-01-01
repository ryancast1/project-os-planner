import { columns } from "./renderers/markets.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readMarket } from "../../supabase/functions/tidbyt-nyc-markets/provider.mjs";
import { renderFrames } from "./frames.mjs";
import { marketHeader, renderMarket } from "./renderers/market-renderer.mjs";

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
  const fallback = await readMarket("sp500", req, now + 3600000);
  assert.equal(fallback.night, false);
  assert.equal(fallback.label, "S&P");
  assert.equal(fallback.time, cash.meta.regularMarketTime * second);
  assert.equal(fallback.points.at(-1)[0], 960);
  const open = Date.parse("2026-12-29T09:35:00-05:00");
  data["^GSPC"] = chart("^GSPC", open, 4950, 5000);
  const regular = await readMarket("sp500", req, open);
  assert.equal(regular.night, false);
  assert.equal(regular.change.toFixed(2), "-1.00");
  assert.equal(regular.points[0][0], 570);
  assert.equal(regular.points.length, 2);
  for (const quote of [overnight, regular]) {
    const frame = renderFrames(
      { app: "stocks", settings: { market: "sp500" } },
      { quote },
    )[0];
    assert.deepEqual(
      frame,
      renderMarket({
        ...quote,

        points: quote.points.map(([t, r]) => ({ t, r })),
      }),
    );
  }
});

test("Sunday 6 PM through Monday 9:29 uses only this session, including across DST", async () => {
  const sunday = Date.parse("2026-03-08T18:00:00-04:00");
  const open = Date.parse("2026-03-09T09:30:00-04:00");
  let data = chart("YM=F", sunday, 101, 100);
  const req = async () => Response.json({ chart: { result: [data] } });
  const first = await readMarket("dow", req, sunday);
  assert.equal(first.points.length, 1);
  assert.equal(first.points[0][0], -360);
  data = chart("YM=F", open - 60000, 102, 100);
  data.timestamp.unshift(sunday / 1000);
  data.indicators.quote[0].close.unshift(101);
  const last = await readMarket("dow", req, open - 60000);
  assert.deepEqual(
    last.points.map((p) => p[0]),
    [-360, 564, 569],
  );
  assert.equal(marketHeader(last).delta, "+2.00%");
  data = chart("^DJI", open, 99, 100);
  const day = await readMarket("dow", req, open);
  assert.deepEqual(
    day.points.map((p) => p[0]),
    [570],
  );
  assert.equal(day.label, "DOW");
  assert.equal(marketHeader(day).delta, "-1.00%");
});
test("Stock ticker shows point change and closing price without after-hours trades", async () => {
  const data = chart("MSFT", now - 3 * 3600000, 102, 100);
  data.timestamp.push(now / 1000);
  data.indicators.quote[0].close.push(120);
  const quote = await readMarket(
    "symbol:MSFT",
    async () => Response.json({ chart: { result: [data] } }),
    now,
  );
  assert.equal(marketHeader(quote).quote, "102.00");
  assert.equal(marketHeader(quote).delta, "+2.00");
  assert.equal(quote.points.at(-1)[0], 960);
  assert.equal(marketHeader({ ...quote, label: "LONGNAME" }).quote, undefined);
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

test("A holiday holds both closes until the first Sunday futures quotes", async () => {
  const close = Date.parse("2026-12-31T16:00:00-05:00");
  const lastOil = close + 3598000;
  const sunday = Date.parse("2027-01-03T18:01:00-05:00");
  const data = {
    "^GSPC": chart("^GSPC", close, 5100, 5000),
    "CL=F": chart("CL=F", lastOil, 77, 78),
  };
  const req = async (url) => {
    const key = decodeURIComponent(new URL(url).pathname.split("/").pop());
    return Response.json({ chart: { result: [data[key]] } });
  };
  assert.equal((await readMarket("sp500", req, sunday)).time, close);
  assert.equal((await readMarket("oil", req, sunday)).time, lastOil);
  data["^GSPC"] = chart("^GSPC", close - 300000, 5099, 5000);
  await assert.rejects(readMarket("sp500", req, sunday), /completed/);
  data["ES=F"] = chart("ES=F", sunday, 5101, 5100);
  data["CL=F"] = chart("CL=F", sunday, 78, 77);
  assert.equal((await readMarket("sp500", req, sunday)).night, true);
  assert.equal((await readMarket("oil", req, sunday)).time, sunday);
});

test("Markets uses WTI prior close, Treasury basis points and BTC over 24 hours", async () => {
  const data = chart("CL=F", now, 102.5, 100);
  // Yahoo sometimes supplies only the quote, with no intraday bars.
  delete data.timestamp;
  delete data.indicators;
  const oil = await readMarket(
    "oil",
    async (url) => {
      assert.match(url, /CL%3DF\?range=1d/);
      return Response.json({ chart: { result: [data] } });
    },
    now,
  );
  assert.deepEqual(oil, { price: 102.5, prior: 100, time: now });
  const quote = {
    treasury: { price: 4.25, prior: 4.3 },
    oil,
    bitcoin: { price: 108000, prior: 120000 },
  };
  assert.deepEqual(
    columns(quote).map((c) => c.lines),
    [
      ["10Y", "4.25%", "↓", "5.0BP"],
      ["OIL", "102.50", "↑", "2.50%"],
      ["BTC", "108000", "↓", "10.00%"],
    ],
  );
  const frame = renderFrames({ app: "markets", settings: {} }, { quote })[0];
  assert.equal(frame.length, 6144);
  for (let y = 0; y < 32; y++) {
    for (const x of [18, 40]) {
      const offset = 3 * (64 * y + x);
      assert.ok(frame[offset] === 32 || frame[offset] === 0);
    }
  }
  assert.deepEqual(columns({ ...quote, oil: null })[1].lines, [
    "OIL",
    "--",
    "-",
    "--",
  ]);
  assert.deepEqual(columns({ oil: { price: 100, prior: 100 } })[1].lines, [
    "OIL",
    "100.00",
    "-",
    "0.00%",
  ]);
  await assert.rejects(
    readMarket(
      "oil",
      async () => Response.json({ chart: { result: [data] } }),
      now + 7200000,
    ),
    /stale/,
  );
});
