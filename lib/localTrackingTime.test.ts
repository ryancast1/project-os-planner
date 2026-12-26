import assert from "node:assert/strict";
import { test } from "node:test";
import { localTrackingTime, trackingDate, trichEditorFields, trichEditorValues, trichLogFields, viceLogFields } from "./localTrackingTime";

test("Romanian morning pulls belong to the local day even while New York is on the prior day", () => {
  const time = localTrackingTime(new Date("2026-11-15T06:00:00+02:00"), "Europe/Bucharest");
  assert.equal(time.localDate, "2026-11-15");
  assert.equal(time.localTime, "06:00:00");
  assert.equal(time.trackingDate, "2026-11-15");
  assert.equal(time.timestamp, "2026-11-15T04:00:00.000Z");
});

test("time-of-day comparisons use the same clock hour in different zones", () => {
  const romania = localTrackingTime(new Date("2026-11-15T13:00:00+02:00"), "Europe/Bucharest");
  const newYork = localTrackingTime(new Date("2026-11-15T13:00:00-05:00"), "America/New_York");
  assert.equal(romania.localTime, newYork.localTime);
  assert.notEqual(romania.timestamp, newYork.timestamp);
});

test("Trich, weed and alcohol all roll over at 4 AM local time", () => {
  for (const [zone, offset] of [["Europe/Bucharest", "+02:00"], ["America/New_York", "-05:00"]]) {
    for (const [clock, day] of [["03:59:59", "2026-11-14"], ["04:00:00", "2026-11-15"]]) {
      const instant = new Date(`2026-11-15T${clock}${offset}`);
      assert.equal(trichLogFields(instant, zone).occurred_on, day);
      assert.equal(trackingDate("2026-11-15", clock), day);
    }
  }
});

test("cutoffs follow wall time across daylight-saving transitions", () => {
  for (const instant of ["2026-03-08T01:59:59-05:00", "2026-11-01T01:30:00-04:00", "2026-11-01T01:30:00-05:00"]) {
    const time = localTrackingTime(new Date(instant), "America/New_York");
    assert.equal(time.trackingDate, instant.startsWith("2026-03") ? "2026-03-07" : "2026-10-31");
  }
  assert.equal(localTrackingTime(new Date("2026-03-08T03:00:00-04:00"), "America/New_York").trackingDate, "2026-03-07");
  assert.equal(localTrackingTime(new Date("2026-10-25T04:00:00+02:00"), "Europe/Bucharest").trackingDate, "2026-10-25");
});

test("logging rereads the device timezone and preserves previously captured fields", () => {
  const previousZone = process.env.TZ;
  try {
    process.env.TZ = "Europe/Bucharest";
    const instant = new Date("2026-11-15T04:00:00Z");
    const pull = trichLogFields(instant);
    const hit = viceLogFields(instant);
    assert.equal(pull.local_time, "06:00:00");
    assert.equal(pull.time_zone, "Europe/Bucharest");
    assert.equal(hit.occurred_on, "2026-11-15");
    assert.equal(hit.occurred_at, "06:00:00");

    process.env.TZ = "America/New_York";
    const nextPull = trichLogFields(instant);
    assert.equal(nextPull.local_time, "23:00:00");
    assert.equal(nextPull.occurred_on, "2026-11-14");
    assert.equal(pull.local_time, "06:00:00");
    assert.equal(pull.occurred_on, "2026-11-15");
    assert.equal(hit.time_zone, "Europe/Bucharest");
  } finally {
    if (previousZone === undefined) delete process.env.TZ;
    else process.env.TZ = previousZone;
  }
});

test("midnight cutoffs cross month and year boundaries without using UTC day buckets", () => {
  assert.equal(localTrackingTime(new Date("2027-01-01T02:30:00+14:00"), "Pacific/Kiritimati").trackingDate, "2026-12-31");
  assert.equal(localTrackingTime(new Date("2026-12-01T03:30:00+02:00"), "Europe/Bucharest").trackingDate, "2026-11-30");
});

test("Eastern time edits round-trip and roll the tracking day across the cutoff", () => {
  const early = trichEditorFields("2026-11-15", "03:59:59", null, null);
  assert.deepEqual(early, {
    occurred_on: "2026-11-14", local_date: "2026-11-15", local_time: "03:59:59",
    time_zone: "America/New_York", submitted_at: "2026-11-15T08:59:59.000Z",
  });
  const draft = trichEditorValues(early.occurred_on, early.submitted_at);
  assert.deepEqual(draft, { date: "2026-11-15", time: "03:59:59" });
  const changed = trichEditorFields(draft.date, "04:00", early.time_zone, early.submitted_at);
  assert.equal(changed.occurred_on, "2026-11-15");
  assert.equal(changed.submitted_at, "2026-11-15T09:00:00.000Z");
});

test("travel pulls show Eastern time and keep the original local tracking day rules", () => {
  const fields = trichEditorFields("2026-07-01", "06:30", "America/Denver", "2026-07-01T10:00:00Z");
  assert.equal(fields.local_time, "04:30:00");
  assert.equal(fields.time_zone, "America/Denver");
  assert.equal(fields.occurred_on, "2026-07-01");
  assert.equal(trichEditorValues(fields.occurred_on, fields.submitted_at).time, "06:30:00");
  const earlier = trichEditorFields("2026-07-01", "05:30", fields.time_zone, fields.submitted_at);
  assert.equal(earlier.occurred_on, "2026-06-30");
});

test("a pull can lose its time and receive a new one", () => {
  const cleared = trichEditorFields("2026-08-20", "", "America/New_York", "2026-08-20T10:00:00Z");
  assert.deepEqual(cleared, {
    occurred_on: "2026-08-20", submitted_at: null, local_time: null, local_date: null, time_zone: null,
  });
  const draft = trichEditorValues(cleared.occurred_on, cleared.submitted_at);
  assert.equal(draft.time, "");
  assert.equal(trichEditorFields(draft.date, "14:15", null, null).submitted_at, "2026-08-20T18:15:00.000Z");
});

test("Eastern edits reject nonexistent times and preserve the repeated hour", () => {
  assert.throws(() => trichEditorFields("2026-03-08", "02:15", null, null), /does not exist/);
  for (const hour of ["05", "06"]) {
    const changed = trichEditorFields("2026-11-01", "01:45", null, `2026-11-01T${hour}:15:00Z`);
    assert.equal(changed.submitted_at, `2026-11-01T${hour}:45:00.000Z`);
  }
});
