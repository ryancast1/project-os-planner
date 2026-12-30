import assert from "node:assert/strict";
import { test } from "node:test";
import { displayAt, toggleBulletin } from "./clock";
import { dec29, modelFor, remainingRisk, scoreDraft, winPercent } from "./draft";

const midnight = Date.parse("2027-01-01T05:00:00Z");
const minute = 60_000;

test("the six evening slots stay aligned to the clock, including after a preview", () => {
  const start = midnight - 240 * minute;
  const cycle = ["countdown", "draft", "countdown", "progress", "countdown", "brian"];
  for (let i = 0; i < 236; i++) {
    const now = start + i * minute;
    assert.equal(displayAt(now).view, cycle[i % cycle.length]);
    assert.equal(displayAt(now + minute - 1).view, cycle[i % cycle.length]);
  }
  const preview = { minute: start / minute, slot: 5 };
  assert.equal(displayAt(start + 39_000, preview).view, "brian");
  assert.equal(displayAt(start + minute, preview).view, "draft");
});

test("Brian Carroll Day starts at midnight January 2 in New York", () => {
  const target = midnight + 86400000;
  const evening = displayAt(midnight - 235 * minute);
  assert.equal(evening.view, "brian");
  assert.equal(evening.brianSeconds, 86400 + evening.seconds);
  assert.equal(displayAt(midnight - 1).brianSeconds, 86401);
  assert.equal(displayAt(midnight).brianSeconds, 86400);
  const after = displayAt(midnight + 3 * minute + 10500);
  assert.equal(after.view, "brian");
  assert.equal(after.seconds, 190);
  assert.equal(after.brianSeconds, 86400 - 190);
  assert.equal(displayAt(target - 1).brianSeconds, 1);
  assert.equal(displayAt(target).brianSeconds, 0);
  assert.equal(displayAt(target + 3 * minute).view, "winner");
  assert.equal(displayAt(target + 365 * minute).view, "draft");
});

test("the final four minutes are countdown only without a manual cue", () => {
  for (const end of [midnight - 2 * 86400000, midnight]) {
    assert.equal(displayAt(end - 4 * minute - 1).view, "draft");
    for (let now = end - 4 * minute; now <= end; now += 1000) {
      const frame = displayAt(now, { minute: Math.floor(now / minute), slot: 1 });
      assert.ok(frame.locked);
      assert.equal(frame.view, "countdown");
      assert.equal(frame.bulletinAt, null);
    }
    assert.equal(displayAt(end + minute).view, "winner");
  }
});

test("B waits ten seconds without changing the display, then plays once over live time", () => {
  for (const start of [midnight - 225 * minute + 47_731, midnight - 130_500, midnight - 100_000]) {
    const cue = toggleBulletin(start);
    assert.equal(cue, start + 10_000);
    const preview = { minute: Math.floor(start / minute), slot: 1 };
    for (const ms of [0, 4999, 9999, 10_000, 10_001, 23_000, 38_999, 39_000, 39_999, 40_000, 75_000]) {
      const now = start + ms;
      const live = displayAt(now, preview);
      const result = displayAt(now, preview, undefined, cue);
      if (ms < 10_000 || ms >= 40_000) {
        assert.deepEqual(result, live);
      } else {
        assert.equal(result.bulletinAt, cue);
        assert.equal(result.view, "bulletin");
        assert.equal(result.rehearsing, false);
        assert.equal(result.seconds, live.seconds);
        assert.equal(result.midnightAt, live.midnightAt);
        assert.equal(result.returning, ms >= 39_000 && live.view === "countdown");
      }
    }
  }
});

test("B can cancel, rearm, and interrupt a late countdown but never displace the finale", () => {
  const now = midnight - 180_000;
  const cue = toggleBulletin(now);
  assert.equal(toggleBulletin(now + 9999, cue), undefined);
  assert.equal(toggleBulletin(now + 12_000, cue), undefined);
  assert.equal(toggleBulletin(now + 40_000, cue), now + 50_000);
  assert.equal(toggleBulletin(midnight - 100_000), midnight - 90_000);
  for (const offset of [-99_999, -60_000, -1, 0, 59_999, 119_999]) {
    assert.equal(toggleBulletin(midnight + offset), undefined);
  }
  assert.equal(toggleBulletin(midnight + 120_000), midnight + 130_000);
});

test("the overnight rotation alternates winner and Brian with the count-up, with one opener", () => {
  const cycle = ["countdown", "winner", "countdown", "brian"];
  for (const end of [midnight - 2 * 86400000, midnight]) {
    for (let second = 0; second < 6 * 3600; second++) {
      const frame = displayAt(end + second * 1000);
      assert.equal(frame.seconds, second);
      assert.equal(frame.countUp, true);
      assert.equal(frame.view, cycle[Math.floor(second / 60) % cycle.length]);
      assert.equal(frame.launchMs, second >= 60 && second < 120 ? (second - 60) * 1000 : null);
    }
    assert.equal(displayAt(end + 360 * minute).countUp, false);
  }
});

test("the projection wipe never jumps the outgoing percentage or odds to January", () => {
  const start = midnight - 237 * minute + 3456;
  const live = displayAt(start);
  assert.equal(live.view, "progress");
  assert.ok(live.progress < 100);
  for (const ms of [0, 100, 350, 500, 999]) {
    const opening = displayAt(start + ms, undefined, { key: "p", start });
    assert.equal(opening.view, "winner");
    assert.equal(opening.midnightAt, null);
    assert.equal(opening.launchMs, ms);
    assert.equal(opening.progress, live.progress);
    assert.equal(opening.minute, live.minute);
  }
});

test("rehearsal returns to live time and never interrupts the actual finale", () => {
  const start = midnight - 180 * minute + 3456;
  assert.equal(displayAt(start, undefined, { key: "p", start }).launchMs, 0);
  assert.equal(displayAt(start + 60_000, undefined, { key: "p", start }).seconds, 120);
  assert.deepEqual(displayAt(start + 75_000, undefined, { key: "p", start }), displayAt(start + 75_000));
  assert.equal(displayAt(midnight - 240_000, undefined, { key: "p", start: midnight - 241_000 }).rehearsing, false);
  assert.equal(displayAt(midnight + minute, undefined, { key: "p", start: midnight }).rehearsing, false);
});

test("Shift+M switches to large seconds exactly at 60, just like the live show", () => {
  const start = midnight - 225 * minute + 731;
  const rehearsal = { key: "shift+m", start } as const;
  for (let ms = 0; ms < 65_000; ms += 125) {
    const live = displayAt(midnight - 65_000 + ms);
    const demo = displayAt(start + ms, undefined, rehearsal);
    assert.equal(live.showMidnight, ms >= 5000);
    assert.equal(demo.showMidnight, live.showMidnight);
    assert.equal(demo.seconds, 65 - Math.floor(ms / 1000));
    assert.equal(demo.midnightAt, start + 65_000);
  }
  assert.equal(displayAt(start + 65_000, undefined, rehearsal).countUp, true);
  assert.equal(displayAt(start + 125_000, undefined, rehearsal).launchMs, 0);
});

test("M matches the actual show from 15 seconds out through the projection and count-up", () => {
  const start = midnight - 225 * minute + 731;
  const rehearsal = { key: "m", start } as const;
  for (let ms = 0; ms < 150_000; ms += 125) {
    const live = displayAt(midnight - 15_000 + ms);
    const demo = displayAt(start + ms, undefined, rehearsal);
    assert.equal(demo.seconds, live.seconds);
    assert.equal(demo.view, live.view);
    assert.equal(demo.countUp, live.countUp);
    assert.equal(demo.launchMs, live.launchMs);
    assert.equal(demo.midnightAt, ms < 76_000 ? start + 15_000 : null);
    assert.equal(live.midnightAt, ms < 76_000 ? midnight : null);
  }
  assert.equal(displayAt(start, undefined, rehearsal).seconds, 15);
  assert.equal(displayAt(start + 5000, undefined, rehearsal).seconds, 10);
  assert.equal(displayAt(start + 14_999, undefined, rehearsal).seconds, 1);
  assert.equal(displayAt(start + 15_000, undefined, rehearsal).seconds, 0);
  assert.equal(displayAt(start + 75_000, undefined, rehearsal).launchMs, 0);
  assert.equal(displayAt(start + 150_000, undefined, rehearsal).rehearsing, false);
});

test("the three players with four deaths use the draft's age rule and split exact ties", () => {
  const model = modelFor(dec29);
  assert.deepEqual(model.standings.slice(0, 3).map(p => [p.name, p.total / p.deaths]),
    [["Stephan", 86.5], ["Bee", 89], ["Brian", 89.75]]);
  // Brian and Bee win with any hit. Scoot needs <89 and Ryan <84.
  const losses = 2 * 109 + 55 + 2 / 2 + 35 + 4 / 2;
  const outcomes = 6 * 109;
  assert.equal(model.wins[1], (outcomes - losses) / outcomes);
  assert.equal(model.wins[0], 1);
});

test("the final day retains risk at midnight and odds rise with no new reports", () => {
  const model = modelFor(dec29);
  const start = midnight - 1440 * minute;
  assert.equal(remainingRisk(start, start), 0.0425);
  assert.ok(remainingRisk(midnight, start) > 0);
  let prior = 0;
  for (let now = start; now <= midnight + 1440 * minute; now += minute) {
    const odds = winPercent(model, now);
    assert.ok(odds > prior && odds < 100);
    assert.equal(winPercent(model, now + minute - 1), odds);
    prior = odds;
  }
  assert.equal(winPercent(model, midnight).toFixed(3), "98.964");
});

test("a Dec 31 hit counts once, even if logged late, and January hits are excluded", () => {
  const board = scoreDraft([
    { seat: 4, celebrity: { age: 74, died_at: "2026-12-31T12:00:00Z" } },
    { seat: 3, celebrity: { age: 64, died_at: "2027-01-01T12:00:00Z" } },
  ]);
  assert.deepEqual(board.reportedDays, ["2026-12-31"]);
  assert.equal(board.scores[2].deaths, 0);
  const model = modelFor(board);
  assert.equal(model.standings[0].name, "Bee");
  assert.ok(winPercent(model, midnight) > winPercent({ ...model, reportedDays: [] }, midnight));
});
