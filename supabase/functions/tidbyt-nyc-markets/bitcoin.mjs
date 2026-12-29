const bucket = 300;
const day = 24 * 60 * 60;

// Interpolate the opening edge between candle closes. The final point uses the latest trade.
export function selectBitcoin(candles, ticker, now = Date.now()) {
  const start = now / 1000 - day;
  const end = now / 1000;
  const price = Number(ticker.price);
  const closes = candles
    .map(([time, , , , close]) => [time + bucket, close])
    .filter(
      ([time, close]) =>
        Number.isFinite(time) &&
        Number.isFinite(close) &&
        close > 0 &&
        time < end,
    )
    .sort(([a], [b]) => a - b);
  const first = closes.findIndex(([time]) => time >= start);
  if (
    !Number.isFinite(price) ||
    price <= 0 ||
    first < 0 ||
    closes.length - first < 275 ||
    closes.at(-1)[0] < end - 2 * bucket ||
    closes[first][0] > start + bucket ||
    (first === 0 && closes[first][0] !== start)
  )
    throw Error("Incomplete BTC/USD history");
  const points = [...closes.slice(Math.max(0, first - 1)), [end, price]];
  let k = 0;
  const prices = Array.from({ length: 64 }, (_, x) => {
    if (x === 63) return price;
    const time = start + (x * day) / 63;
    while (points[k + 1][0] < time) k++;
    const [a, lo] = points[k],
      [b, hi] = points[k + 1];
    return lo + ((hi - lo) * (time - a)) / (b - a);
  });
  return { price, prices, direction: Math.sign(price - prices[0]) };
}
