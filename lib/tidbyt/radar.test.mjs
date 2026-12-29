import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateSync } from "node:zlib";
import sharp from "sharp";
import { createPlacement, validate, radarZoom } from "./rotation.ts";
import { createRadar } from "./radar/history.mjs";
import { annotate, decode, paint } from "./radar/map.mjs";
import { echo } from "./radar/palette.mjs";

const settings = { zoom: "34", loop: "5" };
const start = Date.parse("2026-12-29T02:00:00Z");
const series = (t) =>
  Array.from({ length: 13 }, (_, i) => {
    const time = t / 1000 - 600 * i;
    return { time, path: "/v2/radar/" + time };
  });

test("radar widths, time and settings are constrained", () => {
  const def = {
    renderer: "radar",
    name: "NYC Radar",
    id: "radar",
    defaults: settings,
  };
  const row = createPlacement(def);
  for (const zoom of radarZoom)
    validate({ ...row, settings: { zoom, loop: "10" } }, def);
  validate({ ...row, settings: { ...settings, wetOnly: "true" } }, def);
  for (const bad of [
    { wetOnly: "unexpected" },
    { zoom: "100" },
    { zoom: 24 },
    { loop: "0" },
    { url: "unexpected" },
  ])
    assert.throws(() =>
      validate({ ...row, settings: { ...settings, ...bad } }, def),
    );
});

test("centered weather colors, transparent land, snow and UES marker", async () => {
  assert.equal(echo(0x00a3e0ff).rgba.toString("hex"), "1f9e34ff");
  assert.equal(echo(0xff4400ff).rgba.toString("hex"), "e60000ff");
  assert.equal(echo(0x7fbfffff).rgba.toString("hex"), "bfffffff");
  const input = Buffer.alloc(512 * 512 * 4);
  const png = () =>
    sharp(input, { raw: { width: 512, height: 512, channels: 4 } })
      .png()
      .toBuffer();
  const blank = await decode(await png());
  input.writeUInt32BE(0xff4400ff, 4 * (256 * 512 + 256));
  const wet = await decode(await png());
  const maps = radarZoom.map((z) => paint(blank, z));
  assert.notDeepEqual(maps[0], maps[1]);
  assert.notDeepEqual(maps[1], maps[2]);
  for (const z of radarZoom) {
    const map = paint(wet, z);
    assert.ok(map[3 * (16 * 64 + 32)] > 180);
    const frame = annotate(map, start, true);
    assert.equal(frame.readUIntBE(3 * (16 * 64 + 32), 3), 0xffffff);
    assert.notDeepEqual(frame, annotate(map, start - 600000, false));
  }
  await assert.rejects(decode(Buffer.from("bad")));
});

test("one history across zooms and pins, only fetch the new tile, bound stale fallback", async () => {
  let t = start,
    calls = 0,
    reads = 0,
    offline = false;
  const empty = deflateSync(Buffer.alloc(232 * 116 * 4)).toString("base64");
  const render = createRadar(
    async () => {
      calls++;
      return empty;
    },
    async () => {
      if (offline) throw Error("offline");
      reads++;
      return series(t);
    },
    () => t,
  );
  const [a, b] = await Promise.all([render(settings), render(settings)]);
  assert.equal(a, b);
  const meta = await sharp(a, { animated: true }).metadata();
  assert.deepEqual(
    [meta.width, meta.pageHeight, meta.pages, meta.loop],
    [64, 32, 13, 0],
  );
  assert.deepEqual(meta.delay, [...Array(12).fill(300), 1400]);
  const slow = await render({ zoom: "65", loop: "10" });
  assert.equal(
    (await sharp(slow, { animated: true }).metadata()).delay.reduce(
      (x, y) => x + y,
    ),
    10000,
  );
  assert.equal(reads, 1);
  assert.equal(calls, 13);
  t += 600000;
  const fresh = await render(settings);
  assert.equal(calls, 14);
  assert.notDeepEqual(fresh, a);
  offline = true;
  t += 5 * 60000;
  assert.equal(await render(settings), fresh);
  t += 26 * 60000;
  await assert.rejects(render(settings), /unavailable/);
});

test("invalid radar history fails closed without contacting arbitrary hosts", async () => {
  let calls = 0;
  for (const list of [
    series(start - 3600000),
    [],
    series(start).map((f) => ({ ...f, path: "https://example.invalid" })),
  ]) {
    const render = createRadar(
      async () => {
        calls++;
      },
      async () => list,
      () => start,
    );
    await assert.rejects(render(settings), /unavailable/);
  }
  assert.equal(calls, 0);
});

test("one echo in the oldest frame counts only within the selected zoom and expires", async () => {
  let t = start;
  const input = Buffer.alloc(232 * 116 * 4);
  const dry = deflateSync(input).toString("base64");
  input.writeUInt32BE(0xff4400ff, 4 * (58 * 232 + 200));
  const wet = deflateSync(input).toString("base64");
  const oldest = series(start).at(-1).path;
  const radar = createRadar(
    async (path) => (path === oldest ? wet : dry),
    async () => series(t),
    () => t,
  );
  const filter = { ...settings, wetOnly: true };
  assert.equal(await radar(filter), null);
  assert.ok(await radar(settings));
  const wide = { ...filter, zoom: "65" };
  assert.ok(await radar(wide));
  t += 600000;
  assert.equal(await radar(wide), null);
  assert.ok(await radar({ ...wide, wetOnly: false }));
});
