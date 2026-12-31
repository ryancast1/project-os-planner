import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { displayAt, toggleMemorial } from "./clock";
import { dec29 } from "./draft";
import { memorialAt, memorialDuration, photoPath, pickLabel, portraits } from "./memoriam";

const midnight = Date.parse("2027-01-01T00:00:00-05:00");

test("the photographed picks match the six players' recorded scores", () => {
  assert.equal(new Set(portraits.map(p => p.pick)).size, 20);
  for (const { name } of portraits) assert.ok(existsSync("public" + photoPath(name)), name);
  for (const { name, deaths, total } of dec29.scores) {
    const picks = portraits.filter(p => p.player === name);
    assert.equal(picks.length, deaths);
    assert.equal(picks.reduce((sum, p) => sum + p.age, 0), total);
  }
});

test("only Duvall and Greenspan show keeper credits instead of overall pick numbers", () => {
  const keepers = new Map([
    ["Robert Duvall", "Stephan's Keeper"],
    ["Alan Greenspan", "Ryan's Keeper"],
  ]);
  for (const person of portraits) {
    assert.equal(pickLabel(person), keepers.get(person.name) ?? `No. ${person.pick} overall`);
  }
});

test("I preloads silently, holds each pick seven seconds, then rejoins the live rotation", () => {
  const pressed = midnight - 3_700_319;
  const start = toggleMemorial(pressed);
  assert.equal(start, pressed + 10_000);
  const frame = (ms: number) => displayAt(start + ms, undefined, undefined, undefined, start);
  assert.deepEqual(frame(-1).memorial, { slide: "preload", nextIn: 1 });
  assert.deepEqual(frame(0).memorial, { slide: "opening", nextIn: 4000 });
  for (let i = 0; i < portraits.length; i++) {
    const ms = 4000 + i * 7000;
    assert.deepEqual(frame(ms).memorial, { slide: i, nextIn: 7000 });
    assert.deepEqual(frame(ms + 6999).memorial, { slide: i, nextIn: 1 });
    assert.equal(frame(ms).seconds, displayAt(start + ms).seconds);
  }
  assert.deepEqual(frame(144_000), displayAt(start + 144_000));
  assert.equal(memorialAt(start + 500_000, start), null);
});

test("a second I cancels, and the memorial never cuts into the finale or projection", () => {
  const lastPress = midnight - 394_000;
  const start = toggleMemorial(lastPress);
  assert.equal(start, lastPress + 10_000);
  assert.equal(start + memorialDuration, midnight - 240_000);
  assert.equal(toggleMemorial(lastPress + 500, start), undefined);
  assert.equal(toggleMemorial(start + 8000, start), undefined);
  for (const delta of [-393_999, -240_000, -60_000, 0, 60_000, 119_999]) {
    assert.equal(toggleMemorial(midnight + delta), undefined);
  }
  assert.equal(toggleMemorial(midnight + 120_000), midnight + 130_000);
  assert.equal(displayAt(start, undefined, { key: "m", start }, undefined, start).memorial, null);
  assert.equal(displayAt(start, undefined, undefined, start, start).memorial, null);
});
