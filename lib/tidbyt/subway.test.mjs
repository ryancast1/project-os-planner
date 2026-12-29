import { test } from "node:test";
import assert from "node:assert/strict";
import { PbfWriter } from "pbf";
import { arrivals, createSubway, decodeFeed } from "./subway/arrivals.mjs";
import { subwayFrame } from "./subway/board.mjs";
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

test("72 St uses platform IDs, preserves mixed routes and sorts three distinct trips per side", () => {
  const feed = decodeFeed(
    fixture([
      { id: "fourth", eta: 1520 },
      { id: "N1", route: "N", eta: 630 },
      { id: "first", eta: 55 },
      { id: "first", eta: 55 },
      { id: "nearby", eta: 632 },
      { id: "other", stop: "A22S", eta: 30 },
      { id: "other2", stop: "123N", eta: 30 },
      { id: "d1", stop: "Q03S", eta: -3, leave: 8 },
      { id: "d2", stop: "Q03S", leave: 253 },
      { id: "d3", stop: "Q03S", route: "N", eta: 996 },
      { id: "d4", stop: "Q03S", eta: 1201 },
      { id: "gone", eta: -5 },
      { id: "canceled", status: 3, eta: 10 },
      { id: "deleted", deleted: true, eta: 10 },
      { id: "skipped", skip: 1, eta: 10 },
      { id: "no-data", skip: 2, eta: 10 },
    ]),
  );
  const board = arrivals(feed, now);
  const labels = (trains) => trains.map((t) => t.route + t.minutes);
  assert.deepEqual(labels(board.uptown), ["Q0", "N10", "Q10"]);
  assert.deepEqual(labels(board.downtown), ["Q0", "Q4", "N16"]);
});

test("concurrent previews share the feed and recompute countdowns, then reject stale data", async () => {
  let clock = now * 1000,
    calls = 0;
  const board = createSubway(
    async () => {
      if (++calls > 1) throw Error("offline");
      return new Response(fixture([{ id: "one", eta: 65 }]));
    },
    () => clock,
  );
  const [a, b] = await Promise.all([board(), board()]);
  assert.deepEqual(a, b);
  assert.equal(a.uptown[0].minutes, 1);
  clock += 10000;
  assert.equal((await board()).uptown[0].minutes, 0);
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

test("six slots fit losslessly, with distinct route letters and missing predictions", async () => {
  const rows = {
    uptown: [
      { route: "Q", minutes: 0 },
      { route: "N", minutes: 9 },
      { route: "Q", minutes: 16 },
    ],
    downtown: [
      { route: "N", minutes: 1 },
      { route: "Q", minutes: 11 },
      { route: "Q", minutes: 99 },
    ],
  };
  const frame = subwayFrame(rows);
  const image = await encodeFrames([frame]);
  const { data, info } = await sharp(image)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height], [64, 32]);
  assert.deepEqual(data, frame);
  rows.downtown[0].route = "Q";
  assert.notDeepEqual(subwayFrame(rows), frame);
  const empty = subwayFrame({ uptown: [], downtown: [] });
  for (const y of [13, 26])
    for (const x of [14, 33, 52])
      assert.equal(empty.readUIntBE(3 * (y * 64 + x), 3), 0x506077);
});
