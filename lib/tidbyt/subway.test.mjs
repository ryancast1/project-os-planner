import { test } from "node:test";
import assert from "node:assert/strict";
import { PbfWriter } from "pbf";
import { arrivals, createSubway, decodeFeed } from "./subway/arrivals.mjs";
import { subwayFrames } from "./subway/board.mjs";
import { encodeFrames } from "./frames.mjs";
import sharp from "sharp";

const now = 1798512000;
function fixture(trips, time = now) {
  const p = new PbfWriter();
  p.writeMessage(1, (_, w) => {
    w.writeStringField(1, "1.0");
    w.writeVarintField(3, time);
  });
  for (const trip of trips)
    p.writeMessage(2, (_, w) => {
      w.writeStringField(1, trip.id);
      if (trip.deleted) w.writeVarintField(2, 1);
      w.writeMessage(3, (_, w) => {
        w.writeMessage(1, (_, w) => {
          w.writeStringField(1, trip.id);
          w.writeStringField(5, trip.route ?? "Q");
          if (trip.status) w.writeVarintField(4, trip.status);
        });
        w.writeMessage(2, (_, w) => {
          w.writeStringField(4, trip.stop ?? "Q03N");
          if (trip.skip) w.writeVarintField(5, trip.skip);
          if (trip.eta != null)
            w.writeMessage(2, (_, w) => w.writeVarintField(2, now + trip.eta));
          if (trip.leave != null)
            w.writeMessage(3, (_, w) =>
              w.writeVarintField(2, now + trip.leave),
            );
        });
      });
    });
  return p.finish();
}

test("72 St uses platform IDs, filters before selecting the first two trains each way", () => {
  const feed = decodeFeed(
    fixture([
      { id: "fourth", eta: 1520 },
      { id: "N1", route: "N", eta: 630 },
      { id: "N1", route: "N", eta: 630 },
      { id: "first", eta: 55 },
      { id: "nearby", eta: 632 },
      { id: "other", stop: "A22S", eta: 615 },
      { id: "other2", stop: "123N", eta: 615 },
      { id: "d1", stop: "Q03S", eta: -3, leave: 8 },
      { id: "d2", stop: "Q03S", leave: 253 },
      { id: "d3", stop: "Q03S", route: "N", eta: 996 },
      { id: "d4", stop: "Q03S", eta: 1201 },
      { id: "gone", eta: -5 },
      { id: "canceled", status: 3, eta: 615 },
      { id: "deleted", deleted: true, eta: 615 },
      { id: "skipped", skip: 1, eta: 615 },
      { id: "no-data", skip: 2, eta: 615 },
    ]),
  );
  const board = arrivals(feed, now);
  const labels = (trains) => trains.map((t) => t.route + t.minutes);
  assert.deepEqual(labels(board.uptown), ["N10", "Q10"]);
  assert.deepEqual(labels(board.downtown), ["N16", "Q20"]);
});

test("both directions skip 9:59 and include 10:00 at the start of each slide", () => {
  const feed = decodeFeed(
    fixture([
      { id: "south9", stop: "Q03S", eta: 540 },
      { id: "south959", stop: "Q03S", eta: 599 },
      { id: "south10", stop: "Q03S", eta: 600 },
      { id: "north959", eta: 604 },
      { id: "north10", eta: 605 },
    ]),
  );
  const { downtown, uptown } = arrivals(feed, now, 5);
  assert.deepEqual(downtown, [{ route: "Q", at: now + 600, minutes: 10 }]);
  assert.deepEqual(uptown, [{ route: "Q", at: now + 605, minutes: 10 }]);
});

test("concurrent previews share the feed and recompute countdowns, then reject stale data", async () => {
  let clock = now * 1000,
    calls = 0;
  const board = createSubway(
    async () => {
      if (++calls > 1) throw Error("offline");
      return new Response(fixture([{ id: "one", eta: 665 }]));
    },
    () => clock,
  );
  const [a, b] = await Promise.all([board(), board()]);
  assert.deepEqual(a, b);
  assert.equal(a.uptown[0].minutes, 11);
  clock += 10000;
  assert.equal((await board()).uptown[0].minutes, 10);
  assert.equal(calls, 1);
  clock += 20000;
  assert.equal((await board()).uptown.length, 1);
  clock += 31000;
  await assert.rejects(board(), /No fresh/);
  await assert.rejects(
    createSubway(
      async () => new Response(fixture([], now - 61)),
      () => now * 1000,
    )(),
  );
});

test("Downtown then Uptown get one half each, with an independent badge per train", async () => {
  const rows = {
    downtown: [
      { route: "N", minutes: 10 },
      { route: "Q", minutes: 12 },
    ],
    uptown: [
      { route: "Q", minutes: 16 },
      { route: "Q", minutes: 25 },
    ],
  };
  const frames = subwayFrames(rows);
  const image = await encodeFrames(frames, 5000);
  const meta = await sharp(image, { animated: true }).metadata();
  assert.deepEqual([meta.width, meta.pageHeight, meta.pages], [64, 32, 2]);
  assert.deepEqual(meta.delay, [5000, 5000]);
  assert.deepEqual(
    await sharp(image, { animated: true }).removeAlpha().raw().toBuffer(),
    Buffer.concat(frames),
  );
  const pixel = (i, x, y) => frames[i].readUIntBE(3 * (y * 64 + x), 3);
  for (const y of [1, 17]) {
    // D has a white pixel one column in. U has a gap there.
    assert.equal(pixel(0, 16, y), 0xffffff);
    assert.equal(pixel(1, 16, y), 0);
  }
  rows.downtown[0].route = "Q";
  const changed = subwayFrames(rows);
  assert.notDeepEqual(changed[0], frames[0]);
  assert.deepEqual(changed[0].subarray(16 * 192), frames[0].subarray(16 * 192));
  assert.deepEqual(changed[1], frames[1]);
  const empty = subwayFrames({ uptown: [], downtown: [] });
  for (const frame of empty)
    for (const y of [11, 27])
      assert.equal(frame.readUIntBE(3 * (64 * y + 15), 3), 0xffa500);
});
