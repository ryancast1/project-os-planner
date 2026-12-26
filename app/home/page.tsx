"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { historyWindow, ranges, type HomeData, type RangeKey } from "@/lib/home";
import { displayValue, metrics } from "./metrics";
import HistoryChart from "./HistoryChart";
import styles from "./home.module.css";

const latest = { offset: 0, anchor: 0 };

function useHome(range: RangeKey, { offset, anchor }: typeof latest) {
  const [data, setData] = useState<HomeData>();
  const [error, setError] = useState("");
  const [login, setLogin] = useState(false);
  const [busy, setBusy] = useState(true);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let active = false;
    async function load() {
      if (active) return;
      active = true;
      setBusy(true);
      setError("");
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (signal.aborted) return;
        const query = new URLSearchParams({ range });
        if (offset) {
          query.set("offset", String(offset));
          query.set("anchor", String(anchor));
        }
        const response = session ? await fetch("/api/home?" + query, {
          headers: { Authorization: "Bearer " + session.access_token }, signal, cache: "no-store",
        }) : null;
        const payload = await response?.json();
        if (signal.aborted) return;
        if (!response || response.status === 401 || response.status === 403) {
          setData(undefined);
          setLogin(!response || response.status === 401);
        }
        if (!response?.ok) {
          setError(payload?.error ?? "Sign in to view your apartment readings.");
          return;
        }
        setLogin(false);
        setData(payload);
      } catch {
        if (!signal.aborted) setError("Couldn’t load Home. Check your connection and try again.");
      } finally {
        active = false;
        if (!signal.aborted) setBusy(false);
      }
    }
    const visible = () => { if (!document.hidden) void load(); };
    const timer = window.setInterval(visible, 300000);
    document.addEventListener("visibilitychange", visible);
    const { data: { subscription } } = supabase.auth.onAuthStateChange(event => {
      if (event === "SIGNED_OUT") {
        setData(undefined);
        setRevision(v => v + 1);
      }
    });
    void load();
    return () => {
      controller.abort();
      subscription.unsubscribe();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [range, revision, offset, anchor]);
  return { data, busy, error, login, refresh: () => setRevision(v => v + 1) };
}

export default function Home() {
  const [range, setRange] = useState<RangeKey>("Today");
  const [index, setIndex] = useState(0);
  const [fahrenheit, setFahrenheit] = useState(true);
  const [page, setPage] = useState(latest);
  const { data, busy, error, login, refresh } = useHome(range, page);
  const stale = data && data.fetchedAt - data.current.time > 1200;
  const showing = data?.range === range && data.offset === page.offset &&
    (!page.offset || data.anchor === page.anchor);
  const windowDates = data && historyWindow(range, page.anchor || data.fetchedAt, data.timezone, page.offset);
  const dates = data && windowDates && new Intl.DateTimeFormat("en-US", {
    timeZone: data.timezone, month: "short", day: "numeric", year: "numeric",
  }).formatRange(windowDates.start * 1000, windowDates.end * 1000);

  function navigate(delta: -1 | 1) {
    if (!data) return;
    setPage(previous => {
      const offset = previous.offset + delta;
      return offset > 0 ? { offset, anchor: previous.anchor || data.fetchedAt } : latest;
    });
  }

  const timestamp = data && new Intl.DateTimeFormat("en-US", {
    timeZone: data.timezone, hour: "numeric", minute: "2-digit", timeZoneName: "short",
    ...(stale ? { month: "short", day: "numeric" } : {}),
  }).format(data.current.time * 1000);
  const items = metrics.map((m, i) => i === 0 && !fahrenheit ? { ...m, unit: "°C" } : m);

  return (
    <main className={styles.home}>
      <div className={styles.wrap}>
        <nav className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-1 py-2 hover:text-white">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m14 5-7 7 7 7"/></svg>
            Apps
          </Link>
          <div className="flex items-center gap-3">
            {data && <span className={styles.status} data-stale={!!stale || !!error}>
              {stale || error ? "Last reading" : "Updated"} {timestamp}
            </span>}
            <button aria-label="Refresh readings" className={styles.refresh} disabled={busy} onClick={refresh}>
              <svg className={busy ? "animate-spin" : ""} width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" strokeLinecap="round" strokeWidth="2" fill="none">
                <path d="M20 10A8.2 8.2 0 1 0 19 17M20 4v6h-6"/>
              </svg>
            </button>
          </div>
        </nav>
        <header className="flex justify-between items-center my-5 sm:my-8">
          <div>
            <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight">Home</h1>
            <p className="mt-1.5 text-sm text-[#a5afbe]">Apartment · Netatmo</p>
          </div>
          <div className={styles.segment} role="group" aria-label="Temperature unit">
            {["°F","°C"].map(unit => <button key={unit} aria-pressed={unit === items[0].unit}
              onClick={() => setFahrenheit(unit === "°F")}>{unit}</button>)}
          </div>
        </header>
        {error && <div role="alert" className={styles.message}>
          {error} {login ? <Link className="underline" href="/login?next=/home">Sign in</Link>
            : <button className="underline" onClick={refresh}>Retry</button>}
        </div>}
        {(!login && (data || !error)) && <>
          <div className={styles.cards} role="group" aria-label="Current readings and chart selection">
            {items.map(({ name, unit, color, digits, icon }, i) => {
              const value = data?.current.values[i];
              return <button key={name} aria-pressed={i === index} onClick={() => setIndex(i)}
                style={{ color }} className={styles.card}>
                <span className="flex gap-2 items-center">
                  <svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none">
                    <path d={icon}/>
                  </svg>
                  <span className={styles.sensor}>{name}</span>
                </span>
                <span className={styles.reading}>
                  {value == null ? "—" : displayValue(value, i, fahrenheit).toFixed(digits)}
                  <small>{unit}</small>
                </span>
              </button>;
            })}
          </div>
          <section className={styles.panel} aria-busy={busy} aria-label="History">
            <div className={styles.toolbar}>
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-xl font-semibold tracking-tight">{items[index].name}</h2>
                {page.offset > 0 && <button className={styles.latest} onClick={() => setPage(latest)}>Latest</button>}
              </div>
              <div className={styles.segment} role="group" aria-label="Chart time range">
                {(Object.keys(ranges) as RangeKey[]).map(key => <button key={key} onClick={() => { setRange(key); setPage(latest); }}
                  title={ranges[key].label} aria-pressed={key === range}>{key}</button>)}
              </div>
            </div>
            <div className={styles.navigation} role="group" aria-label="Chart period">
              <button aria-label="Previous period" disabled={!windowDates || windowDates.start <= 0} onClick={() => navigate(1)}>
                <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>
              </button>
              <span aria-live="polite">{dates ?? "Loading…"}</span>
              <button aria-label="Next period" disabled={!page.offset} onClick={() => navigate(-1)}>
                <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>
              </button>
            </div>
            {showing && !data.historyError
              ? <HistoryChart key={range + ":" + page.offset + ":" + index} data={data} index={index} fahrenheit={fahrenheit} metric={items[index]}/>
              : <div className={styles.empty} role="status">{busy ? "Loading readings…" : "History unavailable."}
                {!busy && <button className="underline" onClick={refresh}>Retry</button>}
              </div>}
          </section>
        </>}
      </div>
    </main>
  );
}
