export function parseRain(json, now = Date.now()) {
  const rain = json?.data?.rainfall;
  if (Number(json?.code) !== 0 || !rain) throw Error("No gauge data");
  function read(field) {
    const row = rain[field],
      t = Number(row?.time) * 1000;
    const raw = String(row?.value).trim();
    if (
      !/^\d+(\.\d+)?$/.test(raw) ||
      !Number.isFinite(t) ||
      t > now + 120000 ||
      now - t > 900000
    )
      throw Error("Missing or stale reading");
    const unit = String(row.unit).toLowerCase().replace(/\s/g, "");
    const base = field === "daily" ? unit : unit.replace(/\/(hr|h|hour)$/, "");
    if (!["mm", "in"].includes(base)) throw Error("Unknown units");
    const value = Number(raw) / (base === "mm" ? 25.4 : 1);
    if (value >= 100) throw Error("Invalid value");
    return { value, t };
  }
  const day = read("daily"),
    rate = read("rain_rate");
  return { daily: day.value, rate: rate.value, time: Math.min(day.t, rate.t) };
}
const minute = 60000,
  day = 1440 * minute;
const eastern = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
export function local(t) {
  const p = Object.fromEntries(
    eastern.formatToParts(t).map((x) => [x.type, x.value]),
  );
  return (
    p.year +
    "-" +
    p.month +
    "-" +
    p.day +
    " " +
    p.hour +
    ":" +
    p.minute +
    ":" +
    p.second
  );
}
// Compare cumulative counters at both boundaries, never sum repeated daily values.
function inches(row, v) {
  if (!/^\d+(\.\d+)?$/.test(String(v))) return NaN;
  return row.unit === "in"
    ? Number(v)
    : row.unit === "mm"
      ? Number(v) / 25.4
      : NaN;
}
export function rolling(current, hist, time, days, since) {
  const start = Math.max(since, time - days * day);
  if (!Number.isFinite(start) || time < since) return null;
  const rows = hist?.data?.rainfall;
  const year = local(start).slice(0, 4);
  function point(field, at) {
    const row = rows?.[field];
    const pairs = Object.entries(row?.list || {})
      .map(([k, v]) => [Number(k) * 1000, inches(row, v)])
      .filter(([t, v]) => Number.isFinite(v) && t <= at && at - t <= 6 * minute)
      .sort((a, b) => b[0] - a[0]);
    return pairs[0];
  }
  const a = start === since ? [since, 0] : point("yearly", start);
  if (!a) return null;
  const end = current?.data?.rainfall?.yearly;
  if (
    !end ||
    !Number.isFinite(Number(end.time)) ||
    Math.abs(Number(end.time) * 1000 - time) > 6 * minute
  )
    return null;
  let total = inches(end, end.value);
  if (year !== local(time).slice(0, 4)) {
    const last = point("yearly", Date.parse(year + "-12-31T23:59:59-05:00"));
    if (!last || local(last[0]).slice(0, 4) !== year) return null;
    total += last[1];
  }
  const amount = total - a[1];
  return amount >= 0 && amount < 100 ? Math.round(amount * 1000) / 1000 : null;
}

// No push API, playback code or device credentials in the reader.
export async function readGauge(env, request = fetch, now = Date.now()) {
  const params = new URLSearchParams({
    call_back: "rainfall",
    rainfall_unitid: "13",
  });
  for (const key of ["api_key", "application_key", "mac"]) {
    const value = env("ECOWITT_" + key.toUpperCase())?.trim();
    if (!value) throw Error("Missing gauge configuration");
    params.set(key, value);
  }
  const since = Date.parse(env("ECOWITT_START") || "2026-12-27T11:41:59-05:00");
  if (!Number.isFinite(since) || since > now)
    throw Error("Invalid gauge cutoff");
  const signal = AbortSignal.timeout(13000);
  async function get(path, query) {
    const res = await request(
      "https://api.ecowitt.net/api/v3/device/" + path + "?" + query,
      { signal, redirect: "error" },
    );
    if (!res.ok) throw Error("Gauge request failed");
    return res.json();
  }
  const current = await get("real_time", params);
  const { rate, time } = parseRain(current, now);
  if (time < since) throw Error("Reading predates reset");
  const targets = [time - day, time - 7 * day].filter((t) => t >= since);
  const jan = Date.parse(local(time).slice(0, 4) + "-01-01T00:00:00-05:00");
  if (Math.max(since, time - 7 * day) < jan) targets.push(jan);
  const rows = await Promise.all(
    targets.map(async (at) => {
      const query = new URLSearchParams(params);
      query.set("call_back", "rainfall.yearly");
      query.set("cycle_type", "5min");
      query.set("start_date", local(at - 45 * minute));
      query.set("end_date", local(at + 45 * minute));
      try {
        const result = await get("history", query);
        if (Number(result?.code) === 0) return result?.data?.rainfall?.yearly;
      } catch {
        /* A missing boundary stays unknown. */
      }
    }),
  );
  const yearly = { unit: "in", list: {} };
  for (const row of rows) {
    for (const [key, value] of Object.entries(row?.list ?? {})) {
      const normalized = inches(row, value);
      if (Number.isFinite(normalized)) yearly.list[key] = normalized;
    }
  }
  const hist = { data: { rainfall: { yearly } } };
  return {
    rate,
    time,
    last24: rolling(current, hist, time, 1, since),
    last7: rolling(current, hist, time, 7, since),
  };
}
