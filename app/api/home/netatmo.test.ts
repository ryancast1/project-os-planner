import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readHome } from "./netatmo";

test("a rotated grant survives requests, and history errors preserve current readings", async t => {
  const config = {
    NETATMO_OWNER_ID: "test-owner", NETATMO_CLIENT_ID: "test-client", NETATMO_DEVICE_ID: "test-station",
    NETATMO_CLIENT_SECRET: "test-secret", NETATMO_REFRESH_TOKEN: "original-grant",
  };
  const env = process.env;
  process.env = { ...env, ...config };
  t.after(() => { process.env = env; });
  let saved: { sealed_session: string } | null = null;
  const db = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: () => ({ data: saved }) }) }),
      upsert: (row: { sealed_session: string }) => {
        assert.ok(!row.sealed_session.includes("rotated-grant"));
        saved = row;
        return {};
      },
    }),
  } as unknown as SupabaseClient;
  const grants: string[] = [];
  const now = Math.floor(Date.now() / 1000);
  let expired = false;
  let requested: number[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    const body = options.body as URLSearchParams;
    if (url.endsWith("/token")) {
      grants.push(body.get("refresh_token")!);
      return Response.json({ access_token: "access" + grants.length, refresh_token: "rotated-grant", expires_in: 3600 });
    }
    if (expired && new Headers(options.headers).get("Authorization") === "Bearer access1") {
      return new Response(null, { status: 401 });
    }
    if (url.endsWith("/getstationsdata")) {
      return Response.json({ body: { devices: [{
        _id: "test-station", place: { timezone: "America/New_York" },
        dashboard_data: { time_utc: now, Temperature: 20, CO2: 700 },
      }] } });
    }
    if (expired) return new Response(null, { status: 503 });
    requested = [Number(body.get("date_begin")), Number(body.get("date_end"))];
    return Response.json({ body: { [now]: [20, 30, 1000, 700], [now - 90000]: [18, 35, 1008, 500] } });
  });
  const first = await readHome(db, "1D");
  assert.deepEqual(first.points[0].values, [20, 30, 1000, 700]);
  const previous = await readHome(db, "1D", 1, now);
  assert.deepEqual(requested, [now - 172800, now - 86400]);
  assert.deepEqual(previous.points.map(p => p.time), [now - 90000]);
  assert.equal(previous.current.time, now);
  assert.deepEqual(grants, ["original-grant"]);
  expired = true;
  const last = await readHome(db, "1D");
  assert.deepEqual(grants, ["original-grant", "rotated-grant"]);
  assert.deepEqual(last.current.values, [20, null, null, 700]);
  assert.equal(last.historyError, true);
});
