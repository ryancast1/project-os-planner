import { weatherLocation, type Forecast } from "./weather";

export type Trip = { id: string; name: string; latitude: number; longitude: number; starts_at: string; ends_at: string };
const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: weatherLocation.timezone, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", hourCycle: "h23",
});
export function plannerHour(seconds: number) {
  const parts = Object.fromEntries(clock.formatToParts(seconds * 1000).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}`;
}
export const plannerDate = (seconds: number) => plannerHour(seconds).slice(0, 10);
export const forecastDay = (forecast: Forecast, day: number) =>
  forecast.dayAnchors?.[day] ?? forecast.daily.sunrise[day] ?? forecast.daily.time[day];
export const nextDate = (date: string, days = 1) => new Date(Date.parse(date + "T12:00:00Z") + days * 86400000).toISOString().slice(0, 10);
export const tripAt = (trips: Trip[], hour: string) => trips.find(t => t.starts_at.slice(0, 13) <= hour && hour < t.ends_at.slice(0, 13));

export function tripsOnDate(trips: Trip[], date: string) {
  const start = date + "T00:00:00";
  const end = nextDate(date) + "T00:00:00";
  return trips.filter(trip => trip.starts_at < end && trip.ends_at > start);
}

export function combineForecasts(home: Forecast, trips: Trip[], away: Map<string, Forecast>): Forecast {
  const merged = structuredClone(home);
  merged.trips = trips;
  merged.dayAnchors = home.daily.time.map((_, i) => forecastDay(home, i));
  const fromHourly = home.daily.time.map(() => false);
  merged.daily.precipitation_probability_from_hourly = fromHourly;
  const homeByTime = new Map(home.hourly.time.map((time, i) => [time, i]));
  const awayByTime = new Map([...away].map(([id, forecast]) =>
    [id, new Map(forecast.hourly.time.map((time, i) => [time, i]))]));
  const times = new Set(home.hourly.time);
  for (const [id, forecast] of away) {
    for (const time of forecast.hourly.time) {
      if (tripAt(trips, plannerHour(time))?.id === id) times.add(time);
    }
  }
  merged.hourly.time = [...times].sort((a, b) => a - b);
  const days = new Map<string, number[]>();
  merged.hourly.time.forEach((time, i) => {
    const hour = plannerHour(time);
    const date = hour.slice(0, 10);
    if (!days.has(date)) days.set(date, []);
    days.get(date)!.push(i);
    const trip = tripAt(trips, hour);
    const source = trip ? away.get(trip.id) : home;
    const index = trip ? awayByTime.get(trip.id)?.get(time) : homeByTime.get(time);
    for (const field of Object.keys(home.hourly) as (keyof Forecast["hourly"])[]) {
      if (field === "time") continue;
      if (field === "weather_code") merged.hourly[field][i] = index == null ? null : source?.hourly[field][index] ?? null;
      else if (merged.hourly[field]) merged.hourly[field][i] = index == null ? null : source?.hourly[field]?.[index] ?? null;
    }
  });
  const nowTrip = tripAt(trips, plannerHour(home.current.time));
  if (nowTrip) merged.current = away.get(nowTrip.id)?.current ?? home.current;
  merged.currentName = nowTrip?.name ?? weatherLocation.name;
  home.daily.time.forEach((_, d) => {
    const date = plannerDate(forecastDay(home, d));
    const scheduled = tripsOnDate(trips, date);
    if (!scheduled.length) return;
    const indices = days.get(date) ?? [];
    const wholeDay = scheduled.find(trip => trip.starts_at <= date + "T00:00:00" &&
      trip.ends_at >= nextDate(date) + "T00:00:00");
    const source = wholeDay ? away.get(wholeDay.id) : undefined;
    const j = source?.daily.time.findIndex((_, i) => plannerDate(forecastDay(source, i)) === date) ?? -1;
    if (source && j >= 0) {
      merged.daily.temperature_2m_min[d] = source.daily.temperature_2m_min[j];
      merged.daily.temperature_2m_max[d] = source.daily.temperature_2m_max[j];
      merged.daily.precipitation_probability_max[d] = source.daily.precipitation_probability_max[j];
      merged.daily.weather_code[d] = source.daily.weather_code[j];
    } else {
      const temps = indices.map(i => merged.hourly.temperature_2m[i]).filter(v => v != null);
      const rain = indices.map(i => merged.hourly.precipitation_probability[i]).filter(v => v != null);
      merged.daily.temperature_2m_min[d] = temps.length ? Math.min(...temps) : null;
      merged.daily.temperature_2m_max[d] = temps.length ? Math.max(...temps) : null;
      merged.daily.precipitation_probability_max[d] = rain.length ? Math.max(...rain) : null;
      fromHourly[d] = true;
      const codes = new Map<string | number, number>();
      for (const i of indices) {
        const code = merged.hourly.weather_code[i];
        if (code != null) codes.set(code, (codes.get(code) ?? 0) + 1);
      }
      merged.daily.weather_code[d] = [...codes].sort((a,b) => b[1]-a[1])[0]?.[0] ?? null;
    }
    for (const event of ["sunrise","sunset"] as const) {
      const times: number[] = [];
      for (const [id, forecast] of [[undefined, home] as const, ...scheduled.map(trip => [trip.id, away.get(trip.id)] as const)]) {
        for (const time of forecast?.daily[event] ?? []) {
          if (time == null) continue;
          const hour = plannerHour(time);
          if (hour.startsWith(date) && tripAt(trips, hour)?.id === id) times.push(time);
        }
      }
      merged.daily[event][d] = times.length ? (event === "sunrise" ? Math.min(...times) : Math.max(...times)) : null;
    }
  });
  return merged;
}
