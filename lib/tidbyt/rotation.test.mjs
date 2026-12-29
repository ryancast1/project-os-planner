import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { createHash } from "node:crypto";
import { adjustDuration, createPlacement, validate } from "./rotation.ts";
import { renderFrames, encodeFrames } from "./frames.mjs";
import {
  parseRain,
  rolling,
} from "../../supabase/functions/tidbyt-nyc-rain/ecowitt.mjs";

const now = Date.parse("2026-12-28T12:00:00-05:00");
const rainDefinition = {
  id: "rain",
  name: "WPB Rain",
  renderer: "rain",
  defaults: { sample: "Wet", accent: "#1eebb8" },
};
const rain = createPlacement(rainDefinition);
const stocks = createPlacement({
  id: "stocks",
  name: "Stocks",
  renderer: "stocks",
  defaults: { market: "sp500", symbol: "" },
});
const btc = createPlacement({
  id: "bitcoin",
  name: "Bitcoin",
  renderer: "bitcoin",
  defaults: {},
});
test("versioned placements use their underlying renderer and independent settings", () => {
  const def = { ...rainDefinition, id: "rain-test", name: "Rain test" };
  const row = createPlacement(def);
  validate(row, def);
  row.settings.accent = "#000000";
  assert.notEqual(def.defaults.accent, row.settings.accent);
  validate({ ...row, seconds: 8 }, def);
  assert.equal(adjustDuration(8, 1), 13);
  assert.equal(adjustDuration(13, -1), 8);
  assert.equal(adjustDuration(8, -1), 5);
  assert.equal(adjustDuration(86398, 1), 86400);
  for (const seconds of [4, 7.5, 86401])
    assert.throws(() => validate({ ...row, seconds }, def));
  assert.throws(() =>
    validate({ ...row, settings: { ...row.settings, unexpected: 1 } }, def),
  );
});
test("phone-defined pixel releases center their artwork and preserve animation timing", async () => {
  const def = {
    palette: { x: "#e61923" },
    frames: [
      ["x.", ".x"],
      [".x", "x."],
    ],
    delayMs: 650,
  };
  const frames = renderFrames({ app: "pixels" }, def);
  const offset = (15 * 64 + 31) * 3;
  assert.deepEqual([...frames[0].slice(offset, offset + 3)], [230, 25, 35]);
  const bytes = await encodeFrames(frames, def.delayMs);
  const image = sharp(bytes, { animated: true });
  assert.deepEqual((await image.metadata()).delay, [650, 650]);
  assert.deepEqual(
    await image.removeAlpha().raw().toBuffer(),
    Buffer.concat(frames),
  );
});
test("dry and wet WebP decode to original 64 × 32 pixels and delays", async () => {
  for (const sample of ["Dry", "Wet"]) {
    const frames = renderFrames({
      ...rain,
      settings: { ...rain.settings, sample },
    });
    const bytes = await encodeFrames(frames);
    const image = sharp(bytes, { animated: true });
    const meta = await image.metadata();
    assert.equal(meta.format, "webp");
    assert.equal(meta.width, 64);
    assert.equal(meta.pageHeight ?? meta.height, 32);
    assert.equal(meta.pages ?? 1, sample === "Dry" ? 1 : 2);
    if (sample === "Wet") assert.deepEqual(meta.delay, [2500, 2500]);
    const decoded = await image.removeAlpha().raw().toBuffer();
    assert.deepEqual(decoded, Buffer.concat(frames));
    // RGB hashes from the independently decoded deployed v7 WebPs.
    assert.equal(
      createHash("sha256").update(decoded).digest("hex"),
      sample === "Wet"
        ? "eebf052599d493fa01f272c67c8f51d0d8a5196e5393b8658977daa6d1d38272"
        : "ea84719afdcb1c6642d34e514489d4e53ffa7d37ea5259547731ee469102397f",
    );
  }
  for (const app of [stocks, btc])
    assert.equal(renderFrames(app)[0].length, 6144);
});

test("Ecowitt limits history at the verified reset, rejects stale readings and missing history", () => {
  const since = Date.parse("2026-12-27T11:41:59-05:00");
  const reading = { time: now / 1000, unit: "mm", value: 25.4 };
  const current = {
    code: 0,
    data: {
      rainfall: {
        daily: reading,
        rain_rate: { ...reading, unit: "mm/hr" },
        yearly: reading,
      },
    },
  };
  const hist = {
    data: {
      rainfall: { yearly: { unit: "in", list: { [now / 1000 - 86400]: 0.2 } } },
    },
  };
  assert.equal(parseRain(current, now).rate, 1);
  assert.throws(() => parseRain(current, now + 901000), /stale/);
  assert.equal(rolling(current, hist, now, 1, since), 0.8);
  assert.equal(rolling(current, hist, now, 7, since), 1);
  assert.equal(rolling(current, {}, now, 1, since), null);
});

test("phone preview reconstructs both Rain layouts with custom accent colors", async () => {
  const { sampleArt } = await import("../../scripts/tidbyt-rain-samples.mjs");
  for (const sample of ["Wet", "Dry"]) {
    const art = sampleArt(sample);
    art.palette.a = "#ef1123";
    assert.deepEqual(
      renderFrames({ app: "pixels" }, art),
      renderFrames({
        app: "rain",
        settings: { sample, accent: art.palette.a },
      }),
    );
  }
});

test("live Rain never substitutes sample pixels during an outage", async () => {
  const active = { ...rain, settings: { ...rain.settings, sample: "Live" } };
  validate(active, rainDefinition);
  const { rainFrames } = await import("./renderers/rain-renderer.mjs");
  const missing = renderFrames(active, { reading: null });
  assert.deepEqual(missing, rainFrames(null));
  assert.ok((await encodeFrames(missing)).length > 0);
  const reading = { time: now, rate: 0, last24: 0, last7: 0 };
  assert.deepEqual(renderFrames(active, { reading }), rainFrames(reading));
  assert.notDeepEqual(missing, renderFrames(active, { reading }));
});

test("gauge reader honors reset and recovers partial history across New Year", async () => {
  const { readGauge } = await import(
    "../../supabase/functions/tidbyt-nyc-rain/ecowitt.mjs"
  );
  const time = Date.parse("2027-01-02T01:00:00-05:00");
  const jan = Date.parse("2027-01-01T00:00:00-05:00");
  const env = (k) =>
    k === "ECOWITT_START" ? "2026-12-27T11:41:59-05:00" : "test";
  const value = { time: time / 1000, value: "0.6", unit: "in" };
  const current = {
    daily: value,
    rain_rate: { ...value, value: 0, unit: "in/hr" },
    yearly: value,
  };
  const calls = [];
  const req = async (url, options) => {
    const u = new URL(url);
    assert.equal(options.redirect, "error");
    calls.push(u.pathname);
    if (u.pathname.endsWith("real_time"))
      return Response.json({ code: 0, data: { rainfall: current } });
    if (u.searchParams.get("start_date") === "2027-01-01 00:15:00")
      return new Response(null, { status: 502 });
    return Response.json({
      code: 0,
      data: {
        rainfall: {
          yearly: { unit: "in", list: { [jan / 1000 - 300]: "1.25" } },
        },
      },
    });
  };
  assert.deepEqual(await readGauge(env, req, time), {
    rate: 0,
    time,
    last24: null,
    last7: 1.85,
  });
  assert.equal(calls.length, 3);
});
