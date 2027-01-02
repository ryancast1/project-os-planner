import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {
  renderFrames,
  frameDelay,
  encodeFrames,
  trichTurn,
} from "./frames.mjs";
import { renderTrich } from "./renderers/trich-renderer.mjs";
import { renderElapsed } from "./renderers/elapsed-renderer.mjs";
import { combine } from "../../supabase/functions/tidbyt-nyc-feeds/weather-travel.mjs";

const boundary = Date.parse("2026-03-08T04:00:00-04:00");
const now = boundary - 2000;
const stats = {
  lastMs: now - 100000,
  nextBoundaryMs: boundary,
  today: 4,
  week: 21,
  nextWeek: 28,
  drinks: 1.5,
  month: 18,
  nextMonth: 20,
  trend: Array.from({ length: 121 }, (_, i) => i),
  hours: Array(23).fill(0).concat(3),
};

test("Vices encodes exactly the requested seconds up to the next timer refresh", async () => {
  for (const seconds of [1, 5, 8, 15, 20]) {
    const frames = renderFrames({ app: "elapsed", seconds }, { stats }, now);
    assert.equal(frames.length, Math.min(seconds, 15));
    if (seconds === 1) continue;
    const bytes = await encodeFrames(
      frames,
      frameDelay({ renderer: "elapsed" }),
    );
    const { delay } = await sharp(bytes, { animated: true }).metadata();
    assert.deepEqual(delay, Array(Math.min(seconds, 15)).fill(1000));
  }
});

test("Vices and Trich both roll over at 04:00 during a turn, without resetting elapsed time", async () => {
  const frames = renderFrames({ app: "elapsed" }, { stats }, now);
  assert.deepEqual(frames[1], renderElapsed(107, 4, 3, 1.5, 18 / 30));
  assert.deepEqual(frames[2], renderElapsed(108, 0, 4, 0, 20 / 30));
  const { frames: trich, delays } = trichTurn({ stats }, 15, undefined, now);
  assert.deepEqual(
    trich[1],
    renderTrich(4, 101, stats.trend.slice(0, -1), stats.hours, 23, new Set()),
  );
  assert.deepEqual(
    trich[2],
    renderTrich(0, 102, stats.trend.slice(1), Array(24).fill(0), 0, new Set()),
  );
  for (const [input, timing] of [
    [frames, Array(15).fill(frameDelay({ renderer: "elapsed" }))],
    [trich, delays],
  ]) {
    const bytes = await encodeFrames(input, timing);
    const decoded = sharp(bytes, { animated: true });
    assert.deepEqual((await decoded.metadata()).delay, timing);
    assert.deepEqual(
      await decoded.removeAlpha().raw().toBuffer(),
      Buffer.concat(input),
    );
  }
});

test("a split travel day uses local wall hours, including the missing spring hour", () => {
  const start = Date.parse("2026-03-08T00:00:00-05:00") / 1000;
  const times = Array.from({ length: 23 }, (_, i) => start + i * 3600);
  const feed = (offset) => ({
    hourly: { time: times, temperature_2m: times.map((_, i) => i + offset) },
    current: { time: now / 1000, temperature_2m: offset },
    daily: { time: [] },
  });
  const { chart } = combine(
    feed(10),
    [
      {
        starts_at: "2026-03-08T03:00:00",
        ends_at: "2026-03-08T05:00:00",
        data: feed(60),
      },
    ],
    now,
    1,
  );
  assert.equal(chart.values.length, 24);
  assert.equal(chart.values[2], (11 + 62) / 2);
  assert.equal(chart.values[3], 62);
  assert.equal(chart.values[5], 14);
  assert.equal(chart.mode, "split");
  assert.equal(chart.current, 60);
});
test("Treasury shows both periods and keeps the original timing", async () => {
  const data = {
    rate: 4.3,
    prior: 4,
    day: [4, 4.2, 4.3],
    year: [4.8, 4.5, 4.3],
  };
  const frames = renderFrames({ app: "treasury" }, { data });
  const bytes = await encodeFrames(
    frames,
    frameDelay({ renderer: "treasury" }),
  );
  assert.deepEqual(
    (await sharp(bytes, { animated: true }).metadata()).delay,
    [4000, 4000],
  );
  assert.notDeepEqual(frames[0], frames[1]);
  for (const seconds of [5, 7, 8, 10]) {
    const delay = frameDelay({ renderer: "treasury" }, seconds);
    assert.equal(delay * frames.length, Math.min(seconds, 8) * 1000);
  }
});

test("Dashboard resets both counters at 4 a.m. and keeps the elapsed clock running", () => {
  const config = {
    data: { celsius: 20, outside: 48 },
    stats: {
      lastMs: now - 300000,
      weedNext: boundary,
      trichNext: boundary,
      hits: 3,
      pulls: 7,
    },
  };
  const frames = renderFrames({ app: "dashboard" }, config, now);
  assert.deepEqual(
    renderFrames({ app: "dashboard", seconds: 5 }, config, now),
    frames.slice(0, 5),
  );
  const zeros = renderFrames(
    { app: "dashboard" },
    { ...config, stats: { ...config.stats, hits: 0, pulls: 0 } },
    now,
  );
  assert.notDeepEqual(frames[1], zeros[1]);
  assert.deepEqual(frames[2], zeros[2]);
  assert.notDeepEqual(frames[2], frames[3]);
  assert.equal(frameDelay({ renderer: "dashboard" }), 1000);
});

test("one station lookup serves the four views with separate history windows", async () => {
  const { readStation } = await import(
    "../../supabase/functions/tidbyt-nyc-station/provider.mjs"
  );
  const calls = [];
  const t = now / 1000;
  const request = async (url, opts) => {
    const u = new URL(url);
    calls.push(u.pathname);
    assert.equal(opts.redirect, "error");
    if (u.pathname === "/api/weather") {
      assert.equal(opts.headers, undefined);
      return Response.json({
        current: { time: t, temperature_2m: 57 },
        appleAttribution: { legal: true },
      });
    }
    if (u.pathname.endsWith("getstationsdata"))
      return Response.json({
        body: {
          devices: [
            {
              _id: "test",
              dashboard_data: {
                Temperature: 20,
                Humidity: 44,
                CO2: 500,
                Pressure: 1020,
                time_utc: t,
              },
            },
          ],
        },
      });
    const pressure = u.searchParams.get("type") === "Pressure";
    assert.equal(
      Number(u.searchParams.get("date_begin")),
      t - (pressure ? 172800 : 86400),
    );
    return Response.json({
      body: {
        [t - 10800]: [pressure ? 1010 : 19],
        [t - 300]: [pressure ? 1019 : 20],
      },
    });
  };
  const data = await readStation("test", request, now);
  assert.equal(calls.filter((x) => x.endsWith("getstationsdata")).length, 1);
  for (const app of ["indoor", "inout", "barometer"]) {
    const frames = renderFrames({ app }, { data }, now);
    assert.equal(frames.length, app === "barometer" ? 2 : 1);
    assert.equal(frames[0].length, 6144);
  }
  await assert.rejects(readStation(null, request, now), /session/);
});

test("Trich splits the entire turn evenly, including across 15-second refreshes", async () => {
  for (const seconds of [5, 8, 15, 16, 30, 31, 61]) {
    let time = 0;
    while (time < seconds * 1000) {
      const left = seconds - time / 1000;
      const dwell = Math.min(15, left);
      const { frames, delays } = trichTurn(
        { stats },
        seconds,
        { dwell, remaining: left - dwell },
        now + time,
      );
      assert.equal(
        delays.reduce((a, b) => a + b, 0),
        dwell * 1000,
      );
      if (seconds === 5) {
        const bytes = await encodeFrames(frames, delays);
        assert.deepEqual(
          (await sharp(bytes, { animated: true }).metadata()).delay,
          [1000, 1000, 500, 500, 1000, 1000],
        );
        assert.deepEqual(frames[2].slice(0, 1920), frames[3].slice(0, 1920));
      }
      for (const [i, frame] of frames.entries()) {
        // Hourly baseline at x=8 is gray or white. The trend is aqua or navy.
        assert.equal(frame[3 * (31 * 64 + 8)] >= 64, time < seconds * 500);
        time += delays[i];
      }
    }
    assert.equal(time, seconds * 1000);
  }
});
