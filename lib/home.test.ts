import assert from "node:assert/strict";
import { test } from "node:test";
import { measurements, historyWindow } from "./home";
import { chartReadings } from "../app/weather/metrics";

const zone = "America/New_York";
const time = (iso: string) => Date.parse(iso) / 1000;

test("Today starts at apartment midnight across both DST transitions", () => {
  const spring = time("2026-03-08T18:00Z");
  const fall = time("2026-11-01T18:00Z");
  assert.equal(historyWindow("Today", spring, zone).start, time("2026-03-08T05:00Z"));
  assert.equal(historyWindow("Today", fall, zone).start, time("2026-11-01T04:00Z"));
  assert.equal(historyWindow("1D", spring, zone).start, spring - 86400);
  assert.equal(historyWindow("7D", fall, zone).start, fall - 7 * 86400);
});

test("month windows clamp to shorter months and daily windows include today", () => {
  assert.equal(historyWindow("1M", time("2024-03-31T19:00Z"), zone).start, time("2024-02-29T20:00Z"));
  assert.equal(historyWindow("3M", time("2026-12-26T20:00Z"), zone).start, time("2026-09-27T04:00Z"));
  assert.equal(historyWindow("1Y", time("2026-12-26T20:00Z"), zone).start, time("2025-12-27T05:00Z"));
});

test("raw samples keep zero and missing values distinct and respect both time bounds", () => {
  assert.deepEqual(measurements({ 1: [5], 2: [0, null, 1040, 500], 3: [1], 4: [7] }, 2, 3, false), [
    { time: 2, values: [0, null, 1040, 500] },
    { time: 3, values: [1, null, null, null] },
  ]);
});

test("daily highs and lows use the correct sensor pair, converting only temperature", () => {
  const points = measurements({ 1: [10, 20, 24, 48, 1010, 1020, 400, 920] }, 0, 2, true);
  const data = { offset: 0, anchor: 2, fetchedAt: 2, points, current: points[0], timezone: zone, start: 0, end: 2, range: "1Y", historyError: false } as const;
  const pairs = [0, 1, 2, 3].map(i => chartReadings(data, i, true)[0]);
  assert.deepEqual(pairs.map(p => [p.low, p.high]), [[50, 68], [24, 48], [1010, 1020], [400, 920]]);
  assert.deepEqual(chartReadings(data, 0, false), [{ time: 1, low: 10, high: 20 }]);
});

test("Today steps through complete apartment days, including 23 and 25 hour days", () => {
  for (const [anchor, hours] of [["2026-03-09T16:00Z", 23], ["2026-11-02T16:00Z", 25]] as const) {
    const previous = historyWindow("Today", time(anchor), zone, 1);
    assert.equal(previous.end + 1, historyWindow("Today", time(anchor), zone).start);
    assert.equal(previous.end + 1 - previous.start, hours * 3600);
    assert.equal(historyWindow("Today", time(anchor), zone, 2).end + 1, previous.start);
  }
});

test("6H shows the last six hours and pages across the spring clock change", () => {
  const anchor = time("2026-03-08T12:15Z");
  assert.deepEqual(historyWindow("6H", anchor, zone), {
    start: time("2026-03-08T06:15Z"), end: anchor,
  });
  assert.deepEqual(historyWindow("6H", anchor, zone, 1), {
    start: time("2026-03-08T00:15Z"), end: time("2026-03-08T06:15Z"),
  });
});

test("1D and 7D move by fixed rolling periods even across daylight saving", () => {
  const anchor = time("2026-03-09T13:45Z");
  for (const range of ["1D", "7D"] as const) {
    const duration = (range === "1D" ? 1 : 7) * 86400;
    assert.deepEqual(historyWindow(range, anchor, zone, 2), {
      start: anchor - 3 * duration, end: anchor - 2 * duration,
    });
  }
});

test("monthly paging keeps the original day and daily windows don't repeat dates", () => {
  const anchor = time("2024-03-31T19:00Z");
  assert.deepEqual(historyWindow("1M", anchor, zone, 1), {
    start: time("2024-01-31T20:00Z"), end: time("2024-02-29T20:00Z"),
  });
  for (const range of ["3M", "6M", "1Y"] as const) {
    const previous = historyWindow(range, anchor, zone, 1);
    assert.equal(previous.end + 1, historyWindow(range, anchor, zone).start);
    assert.equal(historyWindow(range, anchor, zone, 2).end + 1, previous.start);
  }
});
