export class StationUnauthorized extends Error {}
export async function readStation(token, request = fetch, nowMs = Date.now()) {
  if (!token) throw Error("No current station session");
  const now = Math.floor(nowMs / 1000);
  const signal = AbortSignal.timeout(14500);
  async function api(path) {
    const r = await request("https://api.netatmo.com/api/" + path, {
      signal,
      redirect: "error",
      headers: { Authorization: "Bearer " + token },
    });
    if (r.status === 401) throw new StationUnauthorized();
    if (!r.ok) throw Error("Station unavailable");
    return (await r.json()).body;
  }
  // The outside temperature has no dependency on the station lookup.
  const outdoorReading = outside().catch(() => null);
  const list = (await api("getstationsdata")).devices.filter(
    ({ dashboard_data: d }) =>
      Number.isFinite(d?.Temperature) &&
      Number.isFinite(d?.time_utc) &&
      d.time_utc > now - 2700 &&
      d.time_utc <= now + 60,
  );
  if (list.length !== 1) throw Error("Expected one current station");
  const {
    _id,
    dashboard_data: { Temperature, Humidity, CO2, Pressure, time_utc },
  } = list[0];
  async function series(type, span, current) {
    if (!Number.isFinite(current)) return null;
    const params = new URLSearchParams({
      device_id: _id,
      type,
      scale: "max",
      optimize: "false",
      date_begin: String(now - span),
      date_end: String(now),
      limit: "1024",
    });
    const body = await api("getmeasure?" + params);
    const samples = new Map();
    for (const [key, values] of Object.entries(body ?? {})) {
      const t = Number(key);
      if (t >= now - span && t <= time_utc && Number.isFinite(values?.[0]))
        samples.set(t, values[0]);
    }
    if (!samples.size) return null;
    samples.set(time_utc, current);
    return [...samples];
  }
  async function outside() {
    const r = await request(
      "https://project-os-planner.vercel.app/api/weather",
      { redirect: "error", signal },
    );
    if (!r.ok) return null;
    const data = await r.json();
    const value = data.current?.temperature_2m;
    return data.appleAttribution?.legal &&
      Number.isFinite(value) &&
      Math.abs(now - data.current.time) < 3600
      ? value
      : null;
  }
  const [temperature, pressure, outdoor] = await Promise.all([
    series("Temperature", 86400, Temperature).catch(() => null),
    series("Pressure", 172800, Pressure).catch(() => null),
    outdoorReading,
  ]);
  return {
    time: time_utc * 1000,
    now,
    celsius: Temperature,
    humidity: Humidity ?? null,
    co2: CO2 ?? null,
    temperature,
    pressure,
    outside: outdoor,
  };
}
