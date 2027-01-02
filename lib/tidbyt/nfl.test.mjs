import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { encodeFrames } from "./frames.mjs";
import { football, scoreboard, weeklyGames } from "./nfl/playback.mjs";
import { box } from "./nfl/nfl-slate.mjs";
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
    competitions: [
      {
        competitors: [
          {
            id: "a",
            homeAway: "away",
            team: { abbreviation: away },
            score: "10",
          },
          {
            id: "h",
            homeAway: "home",
            team: { abbreviation: home },
            score: "14",
          },
        ],
        situation: {
          possession: "a",
          yardsToEndzone: 35,
          down: 2,
          distance: 4,
        },
      },
    ],
  };
}
const history = {
  winprobability: [{ homeWinPercentage: 0.45 }, { homeWinPercentage: 0.6 }],
};

test("the WebP includes every live game in one turn, skipping cancellations", async () => {
  const events = [
    game(1, "BUF", "KC"),
    game(2, "BAL", "PHI"),
    game(3, "MIA", "DET"),
    game(4, "NYG", "DAL"),
  ];
  events[3].status.type.name = "STATUS_POSTPONED";
  const { frames, delay } = await football(
    "nfl",
    15,
    async () => ({ events }),
    now,
  );
  const bytes = await encodeFrames(frames, delay);
  const result = await sharp(bytes, { animated: true }).metadata();
  assert.equal(result.pages, 3);
  assert.deepEqual(result.delay, [15000, 15000, 15000]);
});

test("each app can play all games including the Giants or a specific matchup", async () => {
  const events = [game(1, "BUF", "KC"), game(2, "NYG", "DAL")];
  const read = async (path) =>
    path === "scoreboard"
      ? { events }
      : { ...history, header: { id: path.split("=")[1] } };
  const options = await weeklyGames(read, now);
  assert.equal(options.length, 2);
  assert.match(options[1].label, /NYG @ DAL.*Live/);
  for (const app of ["nfl", "nfl-probability"]) {
    const all = await football(app, 10, read, now);
    assert.equal(all.dwell, 20);
    assert.equal(all.frames.length, 2);
    const selected = await football(app, 10, read, now, "2");
    assert.equal(selected.dwell, 10);
    assert.deepEqual(selected.frames, [all.frames[1]]);
    const expired = await football(app, 10, read, now, "9999");
    assert.deepEqual(expired.frames, all.frames);
  }
  assert.equal(
    await football(
      "nfl-probability",
      10,
      async () => ({ events, winprobability: [] }),
      now,
    ),
    null,
  );
  const partial = await football(
    "nfl-probability",
    10,
    async (path) =>
      path === "scoreboard" ? { events } : { ...history, header: { id: "2" } },
    now,
  );
  assert.equal(partial.frames.length, 1);
  await assert.rejects(
    football(
      "nfl-probability",
      10,
      async () => ({ events, ...history, header: { id: "3" } }),
      now,
    ),
    /Wrong game/,
  );
});

test("full weekly schedule, clean skips and game-day picks", async () => {
  const events = Array.from({ length: 16 }, (_, i) => game(i + 1, "BUF", "KC"));
  for (const e of events) e.status.type.state = "pre";
  const read = async () => ({ events });
  const off = new Date("2026-12-23T18:00:00Z");
  const weekly = await football("nfl-week", 5, read, off);
  assert.equal(await football("nfl", 10, read, off), null);
  assert.equal((await football("nfl", 10, read, off, "2")).frames.length, 1);
  assert.equal(await football("nfl", 10, read, now), null);
  assert.equal((await football("nfl-week", 7, read, now)).dwell, 28);
  assert.equal(weekly.frames.length, 4);
  assert.equal(weekly.delay, 5000);
  assert.equal(weekly.dwell, 20);
  assert.equal(await football("nfl-probability", 10, read, off), null);
  events[0].status.type.state = "in";
  assert.equal(box(events[0]).live, true);
  assert.equal((await football("nfl-week", 5, read, now)).frames.length, 4);
  assert.equal((await football("nfl", 8, read, now)).dwell, 8);
  assert.equal(await football("nfl-probability", 10, read, now, "2"), null);
  assert.equal((await football("nfl", 10, read, now, "2")).frames.length, 1);
});

test("probability chart handles an overtime final and rejects invalid periods", () => {
  const event = game(1, "BUF", "KC");
  event.status = {
    period: 5,
    displayClock: "04:00",
    type: { completed: true },
  };
  const result = series(event, history);
  assert.equal(result.duration, 4200);
  assert.deepEqual(result.points.at(-1), { t: 3960, home: 1, away: 0 });
  event.status.period = 1e9;
  assert.throws(() => series(event, history), /Invalid period/);
});

test("concurrent requests share a scoreboard and stale scores expire on outage", async () => {
  let time = 0,
    calls = 0;
  const read = scoreboard(
    async () => {
      calls++;
      if (time) throw Error("offline");
      return Response.json({ events: [game(1, "BUF", "KC")] });
    },
    () => time,
  );
  await Promise.all([read("scoreboard"), read("scoreboard")]);
  assert.equal(calls, 1);
  time = 15000;
  await assert.rejects(read("scoreboard"), /Scores unavailable/);
  assert.equal(calls, 3);
});

test("A lone game stays up before and after kickoff through midnight Eastern", async () => {
  const single = game(1, "NYG", "DAL");
  single.date = "2027-01-05T01:15:00Z";
  const read = async () => ({ events: [single] });
  for (const [time, state] of [
    ["2027-01-04T13:00Z", "pre"],
    ["2027-01-05T04:59Z", "post"],
  ]) {
    single.status.type.state = state;
    single.status.type.completed = state === "post";
    assert.equal((await football("nfl", 7, read, new Date(time))).dwell, 7);
    assert.equal(
      await football("nfl-probability", 7, read, new Date(time)),
      null,
    );
  }
  const next = new Date("2027-01-05T05:00Z");
  assert.equal(await football("nfl", 7, read, next), null);
  assert.equal((await football("nfl", 7, read, next, "1")).dwell, 7);
  single.status.type.state = "in";
  single.status.type.completed = false;
  assert.equal((await football("nfl", 7, read, next)).dwell, 7);
});

test("Monday doubleheaders skip between games and all three apps skip empty weeks", async () => {
  const events = [game(1, "NYG", "DAL"), game(2, "BUF", "KC")];
  events[0].date = "2027-01-04T18:00Z";
  events[1].date = "2027-01-05T01:00Z";
  events[0].status.type.state = "post";
  events[1].status.type.state = "pre";
  const read = async () => ({ events });
  const monday = new Date("2027-01-04T22:00Z");
  assert.equal(await football("nfl", 10, read, monday), null);
  assert.equal((await football("nfl-week", 5, read, monday)).dwell, 5);
  events.length = 0;
  for (const app of ["nfl", "nfl-week", "nfl-probability"])
    assert.equal(await football(app, 10, read, monday), null);
});
