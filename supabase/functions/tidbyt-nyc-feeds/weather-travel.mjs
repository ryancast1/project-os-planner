// Shared by the current-day chart and seven-day bars. Project OS stores wall
// hours, including those of out-of-zone trips, in America/New_York.
const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
function local(seconds) {
  const { year, month, day, hour, minute } = Object.fromEntries(
    clock.formatToParts(seconds * 1000).map(({ type, value }) => [type, value]),
  );
  return year + "-" + month + "-" + day + "T" + hour + ":" + minute;
}
function plusDays(date, n) {
  return new Date(Date.parse(date + "T12:00Z") + 86400000 * n)
    .toISOString()
    .slice(0, 10);
}
function dailyAt(data, date) {
  const d = data.daily;
  const i = d.time.findIndex((t, i) =>
    local(d.sunrise?.[i] ?? t + 43200).startsWith(date),
  );
  if (i < 0) return null;
  return { low: d.temperature_2m_min[i], high: d.temperature_2m_max[i] };
}
function indexHours(data) {
  return new Map(
    data.hourly.time.map((t, i) => [t, data.hourly.temperature_2m[i]]),
  );
}
function checkRange({ low, high }) {
  if (!Number.isFinite(low) || !Number.isFinite(high) || low > high)
    throw Error("Incomplete forecast range");
}
function slotValues(points) {
  const byHour = new Map(points.map(({ hour, temp }) => [hour, temp]));
  // On spring-forward days there is no 2 am. Interpolate for drawing only.
  const out = Array.from(
    { length: 24 },
    (_, h) =>
      byHour.get(h) ??
      (h === 2 && points.length === 23
        ? (byHour.get(1) + byHour.get(3)) / 2
        : NaN),
  );
  if (!out.every(Number.isFinite))
    throw Error("Incomplete hourly temperatures");
  return out;
}

export function combine(home, trips, now = Date.now(), count = 7) {
  const wall = local(now / 1000),
    first = wall.slice(0, 10);
  const at = (key) =>
    trips.find(
      (t) => t.starts_at.slice(0, 13) <= key && key < t.ends_at.slice(0, 13),
    );
  const feeds = new Map(
    [home, ...trips.map((t) => t.data)].map((d) => [d, indexHours(d)]),
  );
  const times = new Set(home.hourly.time);
  for (const t of trips)
    for (const s of t.data.hourly.time)
      if (at(local(s).slice(0, 13)) === t) times.add(s);
  const hours = new Map();
  for (const s of [...times].sort((a, b) => a - b)) {
    const key = local(s).slice(0, 13),
      date = key.slice(0, 10);
    const source = at(key)?.data ?? home;
    if (!hours.has(date)) hours.set(date, []);
    hours
      .get(date)
      .push({ hour: Number(key.slice(11)), temp: feeds.get(source).get(s) });
  }
  const days = Array.from({ length: count }, (_, i) => {
    const date = plusDays(first, i),
      start = date + "T00",
      end = plusDays(date, 1) + "T00";
    const overlaps = trips.filter(
      (t) => t.starts_at.slice(0, 13) < end && t.ends_at.slice(0, 13) > start,
    );
    const full = overlaps.find(
      (t) => t.starts_at.slice(0, 13) <= start && t.ends_at.slice(0, 13) >= end,
    );
    let range = full
      ? dailyAt(full.data, date)
      : overlaps.length
        ? null
        : dailyAt(home, date);
    if (!range) {
      const points = hours.get(date) ?? [];
      slotValues(points);
      const temps = points.map((p) => p.temp);
      if (!temps.every(Number.isFinite)) throw Error("Incomplete travel day");
      range = { low: Math.min(...temps), high: Math.max(...temps) };
    }
    checkRange(range);
    const day = "SMTWTFS"[new Date(date + "T12:00Z").getUTCDay()];
    return {
      date,
      day,
      ...range,
      mode: full ? "away" : overlaps.length ? "split" : "home",
    };
  });
  if (count !== 1) return { days };
  const active = at(wall.slice(0, 13));
  const { time, temperature_2m: current } = (active?.data ?? home).current;
  if (!Number.isFinite(current) || !Number.isFinite(time))
    throw Error("Incomplete current conditions");
  const hour = Number(wall.slice(11, 13)) + Number(wall.slice(14)) / 60;
  return {
    days,
    chart: {
      ...days[0],
      current,
      time,
      hour,
      away: !!active,
      values: slotValues(hours.get(first) ?? []),
    },
  };
}

async function get(url) {
  const r = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw Error("Weather provider HTTP " + r.status);
  return r.json();
}
async function homeWeather() {
  const data = await get("https://project-os-planner.vercel.app/api/weather");
  if (!data.appleAttribution?.legal)
    throw Error("WeatherKit attribution missing");
  return data;
}
function destination(latitude, longitude) {
  // The Apple trip route needs a signed-in planner session. Do not send
  // session tokens, trip IDs, names, or trip dates to the travel provider.
  const params = new URLSearchParams({
    latitude: latitude.toFixed(2),
    longitude: longitude.toFixed(2),
    hourly: "temperature_2m",
    daily: "temperature_2m_min,temperature_2m_max",
    current: "temperature_2m",
    temperature_unit: "fahrenheit",
    timezone: "America/New_York",
    timeformat: "unixtime",
    forecast_days: "8",
    past_days: "1",
  });
  return get("https://api.open-meteo.com/v1/forecast?" + params);
}
export async function loadWeather({ trips = [] }, count, now = Date.now()) {
  const locations = new Map();
  const first = local(now / 1000).slice(0, 10);
  const rows = trips.filter(
    (t) =>
      t.starts_at < plusDays(first, count) + "T00:00:00" &&
      t.ends_at > first + "T00:00:00",
  );
  const [home, scheduled] = await Promise.all([
    homeWeather(),
    Promise.all(
      rows.map(async (t) => {
        const { latitude: lat, longitude: lon } = t;
        if (
          !Number.isFinite(lat) ||
          !Number.isFinite(lon) ||
          Math.abs(lat) > 90 ||
          Math.abs(lon) > 180
        )
          throw Error("Invalid trip coordinates");
        const key = lat.toFixed(2) + "," + lon.toFixed(2);
        if (!locations.has(key)) locations.set(key, destination(lat, lon));
        return { ...t, data: await locations.get(key) };
      }),
    ),
  ]);
  return combine(home, scheduled, now, count);
}
