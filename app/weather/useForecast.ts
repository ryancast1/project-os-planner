"use client";

import { useEffect, useState } from "react";
import { fetchForecast, type Forecast } from "@/lib/weather";

import { supabase } from "@/lib/supabaseClient";
import { combineForecasts, forecastDay, plannerDate, nextDate, type Trip } from "@/lib/weatherTrips";

async function scheduledForecast(signal: AbortSignal) {
  const [home, { data: { session } }] = await Promise.all([fetchForecast(signal), supabase.auth.getSession()]);
  if (!session) return home;
  const first = plannerDate(forecastDay(home, 0));
  const through = nextDate(plannerDate(forecastDay(home, home.daily.time.length - 1)));
  const { data, error } = await supabase.from("weather_trips").select("*")
    .gt("ends_at", first).order("starts_at").abortSignal(signal);
  if (error && error.code !== "PGRST205" && error.code !== "42P01") throw error;
  const trips: Trip[] = data ?? [];
  const locations = new Map<string, Promise<Forecast>>();
  const upcoming = trips.filter(t => t.starts_at.slice(0, 10) < through);
  const forecasts = await Promise.all(upcoming.map(async t => {
    const coords = [t.latitude,t.longitude].join(",");
    if (!locations.has(coords)) locations.set(coords, fetchForecast(signal, { id: t.id, token: session.access_token }));
    return [t.id, await locations.get(coords)!] as const;
  }));
  return combineForecasts(home, trips, new Map(forecasts));
}

export function useForecast() {
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    let lastSuccess = 0;
    async function refresh() {
      if (pending || Date.now() - lastSuccess < 15 * 60_000) return;
      pending = true;
      try {
        const data = await scheduledForecast(controller.signal);
        if (!controller.signal.aborted) {
          setForecast(data);
          setFailed(false);
          lastSuccess = Date.now();
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally { pending = false; }
    }
    function tripChanged() { setAttempt(n => n + 1); }
    window.addEventListener("weather-trip-changed", tripChanged);
    void refresh();
    const interval = window.setInterval(refresh, 15 * 60_000);
    window.addEventListener("focus", refresh);
    return () => { controller.abort(); window.removeEventListener("weather-trip-changed", tripChanged); clearInterval(interval); window.removeEventListener("focus", refresh); };
  }, [attempt]);
  function retry() {
    setFailed(false);
    setAttempt(n => n + 1);
  }
  return { forecast, failed, retry };
}
