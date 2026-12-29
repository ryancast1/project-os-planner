import test from "node:test";
import assert from "node:assert/strict";
import { stationSession } from "../../supabase/functions/tidbyt-nyc-station/session.mjs";
import { readStation, StationUnauthorized } from "../../supabase/functions/tidbyt-nyc-station/provider.mjs";

test("station handoff, renewal, parallel requests and failure preserve one session", async () => {
  let now = 1000000, calls = 0;
  let state = { access_token: "old", refresh_token: "r0", expires_at: now + 400000 };
  let previous = Promise.resolve();
  const db = {
    begin(fn) {
      let locked = false;
      const next = previous.then(() => fn(async (strings, ...values) => {
        const query = strings.join("?");
        if (query.includes("pg_advisory_xact_lock(568134927)")) {
          locked = true;
          return;
        }
        assert.ok(locked);
        if (query.includes("vault.update_secret")) {
          assert.equal(values[0], "entry");
          state = JSON.parse(values[1]);
          return;
        }
        return [
          { name: "netatmo_refresh_token", value: JSON.stringify(state), id: "entry" },
          { name: "netatmo_client_id", value: "example" },
          { name: "netatmo_client_secret", value: "example" },
        ];
      }));
      previous = next.catch(() => {});
      return next;
    },
  };
  const issue = async (url, options) => {
    assert.equal(url,"https://api.netatmo.com/oauth2/token");
    assert.equal(options.body.get("refresh_token"), "r" + calls);
    calls++;
    return Response.json({ access_token: "a"+calls, refresh_token: "r"+calls, expires_in: 10800 });
  };
  const session = (bad = null, fetcher = issue) => stationSession(db, bad, fetcher, () => now);
  assert.deepEqual(await Promise.all([session(), session()]), ["a1","a1"]);
  assert.equal(calls, 1);
  await assert.rejects(session("a1"), /unavailable/);
  now += 120000;
  assert.deepEqual(await Promise.all([session("a1"), session("a1")]), ["a2","a2"]);
  now += 10700000;
  await assert.rejects(session(null, async () => Response.json({})), /Incomplete/);
  assert.equal(state.refresh_token, "r2");
  assert.equal(await session(), "a3");
  assert.equal(calls, 3);
});

test("only an unauthorized station request signals the need for new access", async () => {
  await assert.rejects(readStation("fixture", async () => new Response("", { status:401 })), StationUnauthorized);
  await assert.rejects(readStation("fixture", async () => new Response("", { status:503 })), /Station unavailable/);
});
