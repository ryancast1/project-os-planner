import assert from "node:assert/strict";
import { test } from "node:test";
import { editedTimestamp, groupEntries, localMinute, partnerNames, updateHistory, type Entry } from "./entries";

function entry(id: string, occurred_at: string): Entry {
  return { id, occurred_at, type: "solo", partner_name: null, rating: null, notes: null };
}

test("local 4 AM groups preserve instants, including across the new year", () => {
  const previous = process.env.TZ;
  try {
    const rows = [entry("a", "2027-01-01T09:00:00Z"), entry("b", "2027-01-01T08:59:59Z")];
    process.env.TZ = "America/New_York";
    assert.deepEqual(groupEntries(rows), [["2027-01-01", [rows[0]]], ["2026-12-31", [rows[1]]]]);
    process.env.TZ = "Europe/Bucharest";
    assert.deepEqual(groupEntries(rows), [["2027-01-01", rows]]);
    assert.equal(rows[1].occurred_at, "2027-01-01T08:59:59Z");
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test("editing keeps sub-minute precision and the repeated hour, and rejects skipped times", () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = "America/New_York";
    const original = "2026-11-01T06:20:01.567Z";
    assert.equal(localMinute(original), "2026-11-01T01:20");
    assert.equal(editedTimestamp(localMinute(original), original), original);
    assert.equal(editedTimestamp("2026-03-08T02:30", original), null);
    assert.equal(editedTimestamp("2026-03-08T04:00", original), "2026-03-08T08:00:00.000Z");
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test("separate entries at the same instant can move or be undone individually", () => {
  const a = entry("a", "2027-01-01T00:00Z");
  const b = { ...a, id: "b" };
  const rows = updateHistory([a], b, false);
  assert.deepEqual(rows, [b, a]);
  const edited = { ...b, occurred_at: "2026-12-30T04:15Z" };
  assert.deepEqual(updateHistory(rows, edited, false), [a, edited]);
  assert.deepEqual(updateHistory(rows, b, true), [a]);
});

test("name suggestions use the latest spelling and omit duplicates and blanks", () => {
  const rows = ["Sample", " sample ", null, " ", "Example"].map((partner_name, i) => ({
    ...entry(String(i), "2027-01-01T00:00Z"), type: "partnered" as const, partner_name,
  }));
  assert.deepEqual(partnerNames(rows), ["Sample", "Example"]);
});
