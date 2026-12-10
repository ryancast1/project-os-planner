import { createClient } from "@supabase/supabase-js";
import { unstable_cache } from "next/cache";
import { weatherLocation } from "@/lib/weather";
import { fetchAppleForecast } from "./apple";
import { fetchOpenMeteo } from "./openMeteo";

const appleForecast = unstable_cache(fetchAppleForecast, ["ues-apple-weather-v1"], { revalidate: 900 });

export async function GET(request: Request) {
  try {
    const configured = process.env.WEATHERKIT_SERVICE_ID || process.env.WEATHERKIT_PRIVATE_KEY || process.env.WEATHERKIT_KEY_PATH;
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: weatherLocation.timezone }).format(new Date());
    let { latitude, longitude } = weatherLocation;
    const trip = new URL(request.url).searchParams.get("trip");
    if (trip) {
      const authorization = request.headers.get("authorization");
      if (!authorization) return new Response(null, { status: 401 });
      const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        global: { headers: { Authorization: authorization } }, auth: { persistSession: false },
      });
      const { data } = await db.from("weather_trips").select("latitude,longitude").eq("id", trip).maybeSingle();
      if (!data) return new Response(null, { status: 404 });
      ({ latitude, longitude } = data);
    }
    const forecast = configured ? await appleForecast(today, latitude, longitude) : await fetchOpenMeteo(request.signal, latitude, longitude);
    return Response.json(forecast);
  } catch {
    return Response.json({ error: "Weather unavailable" }, { status: 503 });
  }
}
