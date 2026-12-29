import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { encodeFrames } from "./frames.mjs";
import { football, scoreboard } from "./nfl/playback.mjs";
import { series } from "./nfl/nfl-probability.mjs";

const now = new Date("2026-12-27T19:20:00Z");
function game(id, away, home) {
  return {
    id: String(id),
    date: "2026-12-27T18:00:00Z",
    status: {
      type: { state: "in", description: "In Progress", completed: false },
      period: 2,
      displayClock: "08:21",
    },
    competitions: [{
      competitors: [
        { id: "a", homeAway: "away", team: { abbreviation: away }, score: "10" },
        { id: "h", homeAway: "home", team: { abbreviation: home }, score: "14" },
      ],
      situation: { possession: "a", yardsToEndzone: 35, down: 2, distance: 4 },
    }],
  };
}
const history = {
  winprobability: [{ homeWinPercentage: 0.45 }, { homeWinPercentage: 0.6 }],
};

test("the WebP includes every live game in one turn, skipping cancellations", async () => {
  const events = [game(1,"BUF","KC"), game(2,"BAL","PHI"), game(3,"MIA","DET"), game(4,"NYG","DAL")];
  events[3].status.type.name = "STATUS_POSTPONED";
  const { frames, delay } = await football("nfl", 15, async () => ({ events }), now);
  const bytes = await encodeFrames(frames, delay);
  const result = await sharp(bytes, { animated: true }).metadata();
  assert.equal(result.pages, 3);
  assert.deepEqual(result.delay, [5000, 5000, 5000]);
});

test("both live views prefer the Giants and reject another game's probabilities", async () => {
  const events = [game(1, "BUF", "KC"), game(2, "NYG", "DAL")];
  events[1].status.type.description = "Halftime";
  const read = async (path) => {
    if (path === "scoreboard") return { events };
    assert.equal(path, "summary?event=2");
    return { ...history, header: { id: "2" } };
  };
  const scores = await football("nfl", 15, read, now);
  const single = await football("nfl", 15, async () => ({ events: events.slice(1) }), now);
  assert.deepEqual(scores.frames, single.frames);
  const chart = await football("nfl-probability", 15, read, now);
  assert.equal(chart.frames[0].length, 6144);
  await assert.rejects(football("nfl-probability", 15, async () =>
    ({ events, ...history, header: { id: "1" } }), now), /Wrong game/);
});

test("probability chart handles an overtime final and rejects invalid periods", () => {
  const event = game(1, "BUF", "KC");
  event.status = { period: 5, displayClock: "04:00", type: { completed: true } };
  const result = series(event, history);
  assert.equal(result.duration, 4200);
  assert.deepEqual(result.points.at(-1), { t: 3960, home: 1, away: 0 });
  event.status.period = 1e9;
  assert.throws(() => series(event, history), /Invalid period/);
});

test("concurrent requests share a scoreboard and stale scores expire on outage", async () => {
  let time = 0, calls = 0;
  const read = scoreboard(async () => {
    calls++;
    if (time) throw Error("offline");
    return Response.json({ events: [game(1, "BUF", "KC")] });
  }, () => time);
  await Promise.all([read("scoreboard"), read("scoreboard")]);
  assert.equal(calls, 1);
  time = 15000;
  await assert.rejects(read("scoreboard"), /Scores unavailable/);
  assert.equal(calls, 3);
});
