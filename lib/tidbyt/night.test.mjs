import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { screenWarning } from "./rotation.ts";
import { createDelivery } from "./delivery.ts";
import { nightClock, clockFace } from "./night.mjs";
import { encodeFrames } from "./frames.mjs";

test("night clock changes on real minutes, even when an overnight request spans midnight", async () => {
  const at = Date.parse("2026-12-29T04:59:50.125Z");
  const { frames, delays } = nightClock(at, 90);
  assert.deepEqual(delays, [9875, 60000, 20125]);
  assert.deepEqual(frames[1], clockFace(Date.parse("2026-12-29T17:00:00Z")));
  const webp = await encodeFrames(frames, delays);
  const pic = sharp(webp, { animated: true });
  const meta = await pic.metadata();
  assert.deepEqual([meta.width, meta.pageHeight, meta.pages], [64, 32, 3]);
  assert.deepEqual(meta.delay, delays);
  assert.deepEqual(
    await pic.removeAlpha().raw().toBuffer(),
    Buffer.concat(frames),
  );
  assert.deepEqual(nightClock(at, 3).delays, [3000]);
});
test("clock follows New York DST without duplicating or skipping physical minutes", () => {
  const spring = nightClock(Date.parse("2026-03-08T06:59:30Z"), 90);
  assert.deepEqual(
    spring.frames[1],
    clockFace(Date.parse("2026-03-08T19:00Z")),
  );
  const fall = nightClock(Date.parse("2026-11-01T05:59:30Z"), 90);
  assert.deepEqual(fall.frames[1], clockFace(Date.parse("2026-11-01T05:00Z")));
});
test("only scheduled clocks render the time when no placement is selected", async () => {
  const run = createDelivery();
  for (const source of ["clock", "blank", undefined]) {
    const result = await run({
      signal: new AbortController().signal,
      select: async () => ({
        ticket: "night",
        row: null,
        definition: null,
        id: null,
        dwell: 90,
        source,
        nightAt: 1234567890,
      }),
      render: async (row, definition, clock) => {
        assert.deepEqual(
          clock,
          source === "clock" ? { at: 1234567890, seconds: 90 } : undefined,
        );
        return Uint8Array.of(1);
      },
      finish: async () => ({ accepted: true }),
    });
    assert.ok(result);
  }
});
test("old recovered failures do not keep the status yellow", () => {
  const screen = { at: 2000, recent: true, lastError: 1000, errors: 1 };
  const state = { playback: { screen }, reasons: { a: "Night mode" } };
  assert.equal(screenWarning(state, false), null);
  assert.ok(screenWarning(state, true));
  assert.ok(screenWarning({ ...state, playback: {} }, false));
  assert.ok(
    screenWarning(
      { ...state, reasons: { a: "Render failed · Retrying soon" } },
      false,
    ),
  );
  screen.recent = false;
  assert.ok(screenWarning(state, false));
});
