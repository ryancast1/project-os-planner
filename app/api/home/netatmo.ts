import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { measurements, ranges, historyWindow, sensors, type HomeData, type RangeKey } from "../../../lib/home";

type Session = { access: string; refresh: string; expires: number };
type Station = {
  _id: string;
  place: { timezone: string };
  dashboard_data: Record<string, number>;
};

export class ConnectionError extends Error {}

async function post(path: string, params: Record<string, string>, access?: string) {
  return fetch("https://api.netatmo.com/" + path, {
    method: "POST", body: new URLSearchParams(params),
    headers: access ? { Authorization: "Bearer " + access } : {},
    signal: AbortSignal.timeout(12000), cache: "no-store", redirect: "error",
  });
}

// Only the server can open this row. Replacing the original grant in the
// environment also retires any cached session for that grant.
function sessionKey() {
  return createHash("sha256").update(JSON.stringify([
    process.env.NETATMO_CLIENT_SECRET, process.env.NETATMO_REFRESH_TOKEN,
  ])).digest();
}

function seal(session: Session) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", sessionKey(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(session)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

function open(value: string): Session | undefined {
  const data = Buffer.from(value, "base64");
  try {
    const cipher = createDecipheriv("aes-256-gcm", sessionKey(), data.subarray(0, 12));
    cipher.setAuthTag(data.subarray(12, 28));
    return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString());
  } catch {
    return undefined;
  }
}

async function getSession(db: SupabaseClient, rejected?: string): Promise<Session> {
  const user_id = process.env.NETATMO_OWNER_ID!;
  const table = db.from("home_netatmo_session");
  const { data, error } = await table.select("sealed_session").eq("user_id", user_id).maybeSingle();
  if (error) throw new ConnectionError("Couldn’t read the saved Netatmo connection.");
  const saved = data && open(data.sealed_session);
  if (saved && saved.access !== rejected && saved.expires > Date.now() + 60000) return saved;

  const refresh = saved?.refresh ?? process.env.NETATMO_REFRESH_TOKEN!;
  const response = await post("oauth2/token", {
    grant_type: "refresh_token", client_id: process.env.NETATMO_CLIENT_ID!,
    client_secret: process.env.NETATMO_CLIENT_SECRET!, refresh_token: refresh,
  });
  const body = await response.json();
  if (body.error === "invalid_grant") throw new ConnectionError("Netatmo authorization expired. Renew the read_station grant.");
  if (!response.ok || !body.access_token || !body.expires_in) throw new Error("Token unavailable");
  const session = {
    access: body.access_token, refresh: body.refresh_token || refresh,
    expires: Date.now() + Number(body.expires_in) * 1000,
  };
  const result = await db.from("home_netatmo_session").upsert({ user_id, sealed_session: seal(session) });
  if (result.error) throw new ConnectionError("Couldn’t save the renewed Netatmo connection.");
  return session;
}

// The route checks the single apartment owner's identity before any requests
// can share a token renewal, including concurrent chart switches.
let pending: Promise<Session> | undefined;
async function accessToken(db: SupabaseClient, rejected?: string) {
  pending ??= getSession(db, rejected).finally(() => { pending = undefined; });
  return (await pending).access;
}

export async function readHome(db: SupabaseClient, range: RangeKey, offset = 0, reference = 0): Promise<HomeData> {
  const device_id = process.env.NETATMO_DEVICE_ID;
  if (!device_id || !process.env.NETATMO_CLIENT_ID || !process.env.NETATMO_CLIENT_SECRET || !process.env.NETATMO_REFRESH_TOKEN) {
    throw new ConnectionError("The Netatmo connection hasn’t been configured on this server.");
  }
  let token = await accessToken(db);
  async function request(path: string, params: Record<string, string>) {
    let response = await post(path, params, token);
    if (response.status === 401 || response.status === 403) {
      token = await accessToken(db, token);
      response = await post(path, params, token);
    }
    if (!response.ok) throw new Error("Netatmo unavailable");
    const data = await response.json();
    if (!data.body) throw new Error("Missing Netatmo data");
    return data.body;
  }

  const { devices } = await request("api/getstationsdata", { device_id });
  const station: Station | undefined = devices.find((d: Station) => d._id === device_id);
  const latest = station?.dashboard_data;
  if (!latest?.time_utc || !station) throw new ConnectionError("No indoor station readings are available.");
  const timezone = station.place.timezone;
  const fetchedAt = Math.floor(Date.now() / 1000);
  const anchor = offset ? reference : fetchedAt;
  const { start, end } = historyWindow(range, anchor, timezone, offset);
  const current = {
    time: latest.time_utc,
    values: sensors.map(key => Number.isFinite(latest[key]) ? latest[key] : null),
  };
  const { scale } = ranges[range];
  const daily = scale === "1day";
  const type = daily
    ? "min_temp,max_temp,min_hum,max_hum,min_pressure,max_pressure,min_co2,max_co2"
    : sensors.join(",");
  const base = { current, range, timezone, start, end, anchor, offset, fetchedAt };
  if (end <= 0) return { ...base, points: [], historyError: false };
  try {
    // Even the longest hourly window fits in one 1024-row request.
    const body = await request("api/getmeasure", {
      device_id, type, scale, date_begin: String(Math.max(0, start)), date_end: String(end),
      limit: "1024", optimize: "false", real_time: "true",
    });
    return { ...base, points: measurements(body, start, end, daily), historyError: false };
  } catch {
    return { ...base, points: [], historyError: true };
  }
}
