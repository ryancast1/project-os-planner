import { unstable_cache } from "next/cache";
import { fetchAppleForecast } from "../apple";

// Fixed public city forecast. No planner session, trips or arbitrary location queries.
const forecast = unstable_cache(
  (day: string) => fetchAppleForecast(day, 26.715, -80.053),
  ["west-palm-beach-weather-v1"],
  { revalidate: 600 },
);
const eastern = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });

export async function GET() {
  try {
    const day = eastern.format(new Date());
    const { current, daily, hourly, appleAttribution } = await forecast(day);
    const isToday = (t: number) => eastern.format(t * 1000) === day;
    const i = daily.time.findIndex(isToday);
    const hours = hourly.time.flatMap((t, j) => isToday(t) ? [j] : []);
    if (i < 0 || hours.length < 23 || !appleAttribution?.legal) throw new Error("Incomplete forecast");
    return Response.json({
      current: { time: current.time, temperature_2m: current.temperature_2m },
      hourly: {
        time: hours.map(j => hourly.time[j]),
        temperature_2m: hours.map(j => hourly.temperature_2m[j]),
      },
      daily: {
        time: daily.time.slice(i, i + 7),
        temperature_2m_min: daily.temperature_2m_min.slice(i, i + 7),
        temperature_2m_max: daily.temperature_2m_max.slice(i, i + 7),
      },
      appleAttribution,
    });
  } catch {
    return Response.json({ error: "Weather unavailable" }, { status: 503 });
  }
}
