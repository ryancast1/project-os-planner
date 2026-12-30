"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { nextDate, type Trip } from "@/lib/weatherTrips";
import s from "./trip-editor.module.css";

type Place = Pick<Trip, "name" | "latitude" | "longitude">;
type Match = Place & { id: number; admin1?: string; country?: string };
const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const displayDate = (day: string) => shortDate.format(new Date(day + "T12:00:00Z"));
const hours = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));

function TripForm({ trip, date, close }: { trip?: Trip; date: string; close: () => void }) {
  const [place, setPlace] = useState<Place | null>(trip ?? null);
  const [query, setQuery] = useState(trip?.name ?? "");
  const [matches, setMatches] = useState<Match[]>([]);
  const [searchMessage, setSearchMessage] = useState("");
  const [start, setStart] = useState(trip?.starts_at.slice(0,10) ?? date);
  const [startHour, setStartHour] = useState(trip?.starts_at.slice(11,13) || "00");
  const midnightEnd = trip?.ends_at.slice(11,13) === "00";
  const [end, setEnd] = useState(trip ? nextDate(trip.ends_at.slice(0,10), midnightEnd ? -1 : 0) : date);
  const [endHour, setEndHour] = useState(trip && !midnightEnd ? trip.ends_at.slice(11,13) : "24");
  const [allDay, setAllDay] = useState(startHour === "00" && endHour === "24");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (place || query.trim().length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
        url.search = new URLSearchParams({ name: query.trim(), count: "7", language: "en" }).toString();
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const results: Match[] = (await response.json()).results ?? [];
        if (!controller.signal.aborted) { setMatches(results); setSearchMessage(results.length ? "" : "No places found."); }
      } catch { if (!controller.signal.aborted) setSearchMessage("Place search unavailable. Try again."); }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, place]);

  async function save(remove = false) {
    setError("");
    if (!remove && (!place || !start || !end)) { setError("Select a place and both dates."); return; }
    const starts_at = start + "T" + (allDay ? "00" : startHour) + ":00:00";
    const ends_at = (allDay || endHour === "24") && end ? nextDate(end) + "T00:00:00" : end + "T" + endHour + ":00:00";
    if (!remove && (end < start || ends_at <= starts_at)) { setError("End must be after start."); return; }
    setBusy(true);
    try {
      const db = supabase.from("weather_trips");
      const values = { name: place?.name, latitude: place?.latitude, longitude: place?.longitude, starts_at, ends_at };
      const request = remove && trip ? db.delete().eq("id", trip.id) : trip ? db.update(values).eq("id", trip.id) : db.insert(values);
      const { error } = await request.select("id").single();
      if (error) {
        setError(error.code === "23P01" ? "These hours overlap another trip. Adjust the dates or edit that trip." : "Couldn’t save the schedule. Check your sign-in and the weather_trips table.");
        return;
      }
      window.dispatchEvent(new Event("weather-trip-changed"));
      close();
    } catch { setError("Couldn’t reach the trip schedule. Try again."); }
    finally { setBusy(false); }
  }
  return <form className={s.tripForm} onSubmit={e => { e.preventDefault(); void save(); }}>
    <label>Location<input type="search" value={query} placeholder="Search city or ZIP code" onChange={e => {
      setQuery(e.target.value); setPlace(null); setMatches([]); setSearchMessage("");
    }} /></label>
    {matches.length > 0 && <div className={s.results}>{matches.map(m => <button key={m.id} type="button" onClick={() => {
      setPlace(m); setQuery(m.name); setMatches([]);
    }}>{[m.name,m.admin1,m.country].filter(Boolean).join(", ")}</button>)}</div>}
    {searchMessage && <small role="status">{searchMessage}</small>}
    <label className={s.allDay}><input type="checkbox" checked={allDay} onChange={e => setAllDay(e.target.checked)} />All day</label>
    <div className={s.tripDates}>
    {(["Start","End"] as const).map(label => {
      const first = label === "Start";
      return <div className={s.tripEndpoint} key={label}><label>{label} date<input type="date" required value={first ? start : end}
        onChange={e => { if (first) { setStart(e.target.value); if (e.target.value > end) setEnd(e.target.value); } else setEnd(e.target.value); }} /></label>
        {!allDay && <label>{label} time<select value={first ? startHour : endHour} onChange={e => (first ? setStartHour : setEndHour)(e.target.value)}>
          {!first && <option value="24">End of day</option>}
          {hours.map(h => <option key={h} value={h}>{Number(h) % 12 || 12} {Number(h) < 12 ? "AM" : "PM"}</option>)}
        </select></label>}</div>;
    })}
    </div>
    <small>Times are in New York time.</small>
    {error && <small role="alert">{error}</small>}
    <div className={s.tripActions}><button disabled={busy} type="submit">{trip ? "Save changes" : "Save location"}</button>
      <button disabled={busy} type="button" onClick={close}>Cancel</button>
      {trip && <button className={s.removeTrip} disabled={busy} type="button" onClick={() => void save(true)}>Remove trip</button>}
    </div>
  </form>;
}

export default function TripEditor({ date, trips, activeId, close }: { date: string; trips: Trip[]; activeId?: string; close: () => void }) {
  const [id, setId] = useState(activeId ?? "");
  const trip = trips.find(t => t.id === id);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus(); }, []);
  return <section className={s.editor} aria-label="Weather location schedule">
    <header className={s.editorHeader}>
      <h2 id="trip-title" ref={title} tabIndex={-1}>Weather location</h2>
      <button type="button" aria-label="Back to forecast" onClick={close}>×</button>
    </header>
    {trips.length > 0 && <div className={s.tripPickerRow}>
      <label className={s.tripPicker}>Saved trips
        <select value={id} onChange={event => setId(event.target.value)}>
          <option value="" disabled>Choose a saved trip</option>
          {trips.map(trip => {
            const start = trip.starts_at.slice(0, 10);
            const end = trip.ends_at.slice(0, 10);
            const lastDay = trip.ends_at.slice(11, 13) === "00" ? nextDate(end, -1) : end;
            const dateRange = start === lastDay ? displayDate(start) : displayDate(start) + " – " + displayDate(lastDay);
            return <option key={trip.id} value={trip.id}>{trip.name} · {dateRange}</option>;
          })}
        </select>
      </label>
      <button type="button" className={s.addTrip} onClick={() => {
        setId("");
        requestAnimationFrame(() => title.current?.focus({ preventScroll: true }));
      }} disabled={!trip}>+ Add trip</button>
    </div>}
    <TripForm key={id} date={date} trip={trip} close={close} />
  </section>;
}
