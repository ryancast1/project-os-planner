"use client";

import { Children, useEffect, useState, type ReactNode } from "react";
import clsx from "clsx";
import { findWeedHabitId, isBuiltInHabit, TRICH_START_ISO, WEED_AUTOMATION_START_ISO } from "@/lib/habits";
import { trackingDate } from "@/lib/localTrackingTime";
import { supabase } from "@/lib/supabaseClient";
import { useTrackingDay } from "@/lib/useTrackingDay";

async function loadActivity(date: string, signal: AbortSignal) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("No session");

  // Pulls already have a tracking date. A and W can extend into the next morning.
  const next = new Date(date + "T12:00:00Z");
  next.setUTCDate(next.getUTCDate() + 1);
  const tomorrow = next.toISOString().slice(0, 10);
  const belongsToDay = (row: { occurred_on: string; occurred_at: string | null }) =>
    (row.occurred_at ? trackingDate(row.occurred_on, row.occurred_at) : row.occurred_on) === date;
  const pulls = (kind: number) => supabase.from("trich_events")
    .select("id", { count: "exact", head: true })
    .eq("user_id", session.user.id).eq("occurred_on", date).eq("trich", kind)
    .abortSignal(signal);

  const [t1, t2, a, w, logs, habits, gym, runs] = await Promise.all([
    pulls(1),
    pulls(2),
    date >= WEED_AUTOMATION_START_ISO ? supabase.from("alcohol_entries").select("occurred_on,occurred_at,standard_drinks")
      .eq("user_id", session.user.id).in("occurred_on", [date, tomorrow]).abortSignal(signal) : null,
    date >= WEED_AUTOMATION_START_ISO ? supabase.from("weed_hits").select("occurred_on,occurred_at")
      .eq("user_id", session.user.id).in("occurred_on", [date, tomorrow]).abortSignal(signal) : null,
    supabase.from("habit_logs").select("habit_id").eq("done_on", date).abortSignal(signal),
    // Include archived habits that were completed on the selected day.
    supabase.from("habits").select("id,name,short_label,is_active").order("created_at").abortSignal(signal),
    supabase.from("workout_sessions").select("id,workout_slug,workout_name,compact,notes")
      .eq("performed_on", date).order("submitted_at").abortSignal(signal),
    supabase.from("running_runs").select("id,distance,distance_unit,duration_seconds,temperature_f,is_east_river_3k,notes")
      .eq("run_date", date).order("created_at").abortSignal(signal),
  ]);

  const done = new Set(logs.data?.map((log) => log.habit_id));
  const entries = a?.data?.filter(belongsToDay);
  const hits = w?.data?.filter(belongsToDay).length;
  const weedId = findWeedHabitId(habits.data ?? []);
  return {
    totals: {
      T1: t1.count,
      T2: t2.count,
      A: entries?.reduce((sum, row) => sum + Number(row.standard_drinks), 0),
      W: hits,
    },
    noEntries: entries?.length === 0,
    weedLogged: !!weedId && done.has(weedId),
    habits: (habits.data ?? [])
      .filter((h) => (h.is_active || done.has(h.id)) && !isBuiltInHabit(h))
      .map((h) => ({
        id: h.id,
        label: (h.short_label?.trim() || h.name.trim()).slice(0, 3).toUpperCase(),
        done: done.has(h.id),
      })),
    gym: gym.data,
    runs: runs.data,
    incomplete: [t1, t2, a, w, logs, habits, gym, runs].some((result) => result?.error),
  };
}

type Activity = Awaited<ReturnType<typeof loadActivity>>;

function HabitRow({ activity, date, started }: { activity: Activity; date: string; started: boolean }) {
  const trich = started && date >= TRICH_START_ISO;
  const automated = date >= WEED_AUTOMATION_START_ISO;
  const squares = [
    { id: "T1", label: "T1", done: trich && activity.totals.T1 === 0 },
    { id: "T2", label: "T2", done: trich && activity.totals.T2 === 0 },
    { id: "A", label: "A", done: started && automated && activity.noEntries },
    { id: "W", label: "W", done: started && (automated ? activity.totals.W === 0 : activity.weedLogged) },
    { id: "GYM", label: "GYM", done: !!activity.gym?.length },
    { id: "RUN", label: "RUN", done: !!activity.runs?.length },
    ...activity.habits,
  ];
  return (
    <ul aria-label="Habits" className="grid grid-flow-col auto-cols-[minmax(24px,1fr)] gap-[3px] overflow-x-auto max-[360px]:-mx-2.5 sm:gap-1.5">
      {squares.map(({ id, label, done }) => (
        <li
          key={id}
          className={clsx(
            "grid aspect-square w-full max-w-12 place-items-center justify-self-center rounded-lg border font-semibold whitespace-nowrap sm:text-xs",
            label.length === 3 ? "text-[9px]" : "text-[11px]",
            done ? "border-emerald-400/70 bg-emerald-300 text-neutral-900" : "border-neutral-800 bg-neutral-900 text-neutral-200"
          )}
        >
          {label}<span className="sr-only">{done ? " done" : " not done"}</span>
        </li>
      ))}
    </ul>
  );
}

function WorkoutDetails({ gym, runs }: Pick<Activity, "gym" | "runs">) {
  const heading = "mb-2 text-xs font-semibold uppercase text-neutral-400";
  const notes = "mt-0.5 whitespace-pre-wrap text-[13px] text-neutral-300";
  return (
    <>
      {!!gym?.length && (
        <section>
          <h3 className={heading}>Gym</h3>
          <ul className="space-y-2.5">
            {gym.map((session) => {
              const name = session.workout_name?.trim() ||
                session.workout_slug.replace(/-/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase());
              // Custom workouts can include the exercise name in the saved summary.
              const compact = session.compact?.trim() || "";
              const detail = compact.startsWith(name + " - ") ? compact.slice(name.length + 3) : compact;
              return (
                <li key={session.id}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="font-medium">{name}</span>
                    {detail !== name && <span className="tabular-nums text-neutral-400">{detail}</span>}
                  </div>
                  {session.notes && <p className={notes}>{session.notes}</p>}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {!!runs?.length && (
        <section>
          <h3 className={heading}>{runs.length === 1 ? "Run" : "Runs"}</h3>
          <ul className="space-y-2.5">
            {runs.map((run) => (
              <li key={run.id}>
                <div className="flex flex-wrap items-baseline gap-x-3 tabular-nums">
                  {run.is_east_river_3k && <span className="font-medium">East River 3K</span>}
                  <span>{Number(run.distance)} {run.distance_unit}</span>
                  <span>{Math.floor(run.duration_seconds / 60)}:{String(run.duration_seconds % 60).padStart(2, "0")}</span>
                  {run.temperature_f != null && <span className="text-neutral-400">{run.temperature_f}&deg;F</span>}
                </div>
                {run.notes && <p className={notes}>{run.notes}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export default function DayActivity({ date, children }: { date: string; children: ReactNode }) {
  const { localDate, trackingDate: trackingToday } = useTrackingDay();
  const future = date > localDate;
  const showTotals = date <= trackingToday;
  const labels = date >= WEED_AUTOMATION_START_ISO ? (["T1", "T2", "A", "W"] as const) : (["T1", "T2"] as const);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (future) return;
    const controller = new AbortController();
    loadActivity(date, controller.signal).then((data) => {
      if (!controller.signal.aborted) setActivity(data);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [date, future, showTotals, attempt]);

  return (
    <div className="space-y-4 overflow-y-auto overscroll-contain px-5 pb-5 text-sm text-neutral-100 [overflow-wrap:anywhere]">
      {showTotals && (
        <dl className="grid grid-flow-col auto-cols-fr divide-x divide-neutral-800 border-y border-neutral-800 py-2.5 text-center">
          {labels.map((label) => {
            const value = activity?.totals[label];
            return (
              <div key={label}>
                <dt className="text-xs font-semibold text-neutral-400">{label}</dt>
                <dd className="text-lg font-semibold tabular-nums">
                  {value == null ? "—" : value.toLocaleString(undefined, { maximumFractionDigits: 1 })}
                </dd>
              </div>
            );
          })}
        </dl>
      )}
      {(failed || activity?.incomplete) && (
        <div role="alert" className="flex items-center justify-between gap-2 text-xs text-neutral-400">
          Some activity couldn&rsquo;t load.
          <button type="button" className="p-2 font-medium text-neutral-100 underline" onClick={() => {
            setActivity(null);
            setFailed(false);
            setAttempt((n) => n + 1);
          }}>Retry</button>
        </div>
      )}
      {activity && <HabitRow activity={activity} date={date} started={showTotals} />}
      {children}
      {activity && <WorkoutDetails gym={activity.gym} runs={activity.runs} />}
      {!showTotals && !failed && !activity && !Children.toArray(children).length && (
        <p className="text-neutral-400">{future ? "Nothing scheduled." : "Loading…"}</p>
      )}
    </div>
  );
}
