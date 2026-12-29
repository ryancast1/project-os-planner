"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import {
  type App,
  type Placement,
  type Rotation,
  type Command,
  marketFeed,
  screenWarning,
} from "@/lib/tidbyt/rotation";
import AppGroups from "./Group";
import { DisplayEditor, Editor, Frame } from "./Editor";
import { useDevice } from "./useDevice";
import { simulate } from "./preview";

const format = (time: number) =>
  new Date(time).toLocaleString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  }) + " ET";

function Simulation({ state }: { state: Rotation }) {
  const [result, setResult] = useState<{
    image: Blob;
    id: string | null;
    at: number;
    brightness: number;
    clock: boolean;
    rainAt: number | null;
    marketAt: number | null;
    dataAt: number | null;
  }>();
  const [message, setMessage] = useState("Rendering…");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number;
    async function play() {
      let seconds = 10;
      try {
        const next = await simulate(signal);
        if (signal.aborted) return;
        seconds = next.seconds;
        setResult({ ...next, at: Date.now() });
        setMessage("");
      } catch {
        if (signal.aborted) return;
        setResult(undefined);
        setMessage("Could not render. Retrying shortly.");
      }
      timer = window.setTimeout(() => setTick((v) => v + 1), seconds * 1000);
    }
    // Defer the request so unmounts and rapid changes do not consume turns.
    timer = window.setTimeout(play, 100);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [state.revision, tick]);
  return (
    <section aria-label="Simulated display">
      {result && (
        <>
          <Frame
            blob={result.image}
            brightness={result.clock ? 100 : result.brightness}
          />
          <p>
            Last simulated fetch ·{" "}
            {result.id
              ? (state.rows.find((r) => r.id === result.id)?.name ??
                "App changed")
              : result.clock
                ? "Night clock · Preview at full brightness"
                : "Screen blank"}{" "}
            · {format(result.at)}
            {result.dataAt && <> · Data {format(result.dataAt)}</>}
            {result.marketAt && <> · Quote {format(result.marketAt)}</>}
            {result.rainAt && <> · Gauge {format(result.rainAt)}</>}
          </p>
        </>
      )}
      <p role="status">{message}</p>
      <button onClick={() => setTick((v) => v + 1)}>Next frame</button>
    </section>
  );
}

function AppHeader({ onDisplay }: { onDisplay?: () => void }) {
  return (
    <header className="top">
      <Link
        href="/"
        className="home-link h-9 w-[60px] rounded-xl border border-white/10 bg-white/5 grid place-items-center text-xs font-semibold text-white/80 hover:text-white hover:bg-white/10 active:scale-[0.97] transition"
      >
        Home
      </Link>
      <h1>Apps</h1>
      {onDisplay && <button onClick={onDisplay}>Display</button>}
    </header>
  );
}

function RotationManager({ owner }: { owner: string }) {
  const { state, notice, pending, duration, send, flush } = useDevice(owner);
  const [editor, setEditor] = useState<{
    kind: "app" | "display";
    row?: Placement;
    catalog: App[];
    revision: number;
  }>();

  const [simulate, setSimulate] = useState(false);
  const [grouped, setGrouped] = useState(true);
  const displayRevision = useRef(0);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) setSimulate(false);
    };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);
  if (!state)
    return (
      <>
        <AppHeader />
        <p role="status">{notice.text || "Loading…"}</p>
      </>
    );
  const warning = screenWarning(state, notice.error);
  const { pins, mutes, expiry, reasons, mutedCategories } = state;
  const playlist = state.eligible.map(
    (id) => state.rows.find((row) => row.id === id)!,
  );
  const muted = new Set(mutes.map((m) => m.id));
  const commit = (cmd: Command) => void send(cmd).catch(() => {});
  const close = () => setEditor(undefined);
  const open = async (kind: "app" | "display", row?: Placement) => {
    try {
      const latest = await flush();
      if (!latest) return;
      displayRevision.current = latest.revision;
      setEditor({
        kind,
        catalog: latest.catalog,
        row: latest.rows.find((item) => item.id === row?.id),
        revision: latest.revision,
      });
    } catch {
      /* Storage error is shown in the status line. */
    }
  };
  return (
    <>
      <AppHeader onDisplay={() => open("display")} />
      <details
        id="health"
        data-state={warning ? "warning" : "ok"}
        onToggle={(e) => {
          if (!e.currentTarget.open) setSimulate(false);
        }}
      >
        <summary>
          Tidbyt · Rotation and status
          <span className="sr-only"> · {warning ?? "Screen connected"}</span>
        </summary>
        <div>
          {warning && <p role="status">{warning}</p>}
          The simulator runs separately from the screen.
          <br />
          {state.rows.some((r) => r.settings.sample === "Live")
            ? state.rainAt
              ? "Rain gauge · " + format(state.rainAt)
              : "Rain gauge · Waiting for fresh data"
            : "Rain · Sample data"}{" "}
          {state.rows.map((row) => {
            const renderer = state.catalog.find(
              (app) => app.id === row.app,
            )?.renderer;
            const feed = marketFeed(renderer ?? "", row.settings);
            if (!feed && renderer !== "stocks") return null;
            const time = feed && state.marketAt?.[feed];
            return (
              <div key={row.id}>
                {row.name} ·{" "}
                {time
                  ? "Quote " + format(time)
                  : feed
                    ? "Waiting for a fresh quote"
                    : "Sample data"}
              </div>
            );
          })}
          <br />
          {state.dark
            ? state.display.night === "clock"
              ? "Night mode · Dim clock"
              : "Night mode · Screen off"
            : playlist.length
              ? "Eligible: " + playlist.map((r) => r.name).join(", ")
              : "No eligible apps."}
          {state.rows.map((r) =>
            reasons[r.id] ? (
              <div key={r.id}>
                {r.name} · {reasons[r.id]}
              </div>
            ) : null,
          )}
          {expiry !== null && <div>Next expiry · {format(expiry)}</div>}
          {[...pins, ...mutes].map(
            (o) =>
              o.until && (
                <div key={o.id + (pins.includes(o) ? "pin" : "mute")}>
                  {state.rows.find((r) => r.id === o.id)?.name} ·{" "}
                  {pins.includes(o) ? "Pinned" : "Muted"} until{" "}
                  {format(o.until)}
                </div>
              ),
          )}
          {state.playback.screen?.at && (
            <div>
              Last image served · {format(state.playback.screen.at)} · Playback
              unconfirmed
            </div>
          )}
          {state.playback.screen?.lastError && (
            <div>
              Last render failure · {format(state.playback.screen.lastError)} ·{" "}
              {state.playback.screen.errors} total
            </div>
          )}
          <p>
            <button onClick={() => setSimulate(!simulate)}>
              {simulate ? "Stop simulation" : "Simulate rotation"}
            </button>
          </p>
          {simulate && <Simulation state={state} />}
        </div>
      </details>
      <p
        className={"notice" + (notice.error ? " error" : "")}
        role="status"
        aria-live="polite"
      >
        {notice.text}
      </p>
      <section className="toolbar">
        <div className="app-views" role="group" aria-label="App view">
          <button aria-pressed={grouped} onClick={() => setGrouped(true)}>
            Categories
          </button>
          <button aria-pressed={!grouped} onClick={() => setGrouped(false)}>
            Rotation
          </button>
        </div>
        <button onClick={() => open("app")}>Add app</button>
      </section>
      {!state.rows.length && !grouped && (
        <p className="empty">No apps. Add one to get started.</p>
      )}
      <AppGroups
        rows={state.rows}
        grouped={grouped}
        pins={pins.map((p) => p.id)}
        mutedCategories={mutedCategories}
        layout={state.categoryLayout}
        assign={(row, category, to) =>
          commit({ type: "categorize", id: row.id, category, to })
        }
        muteCategory={(category, muted) =>
          commit({ type: "categoryMute", category, muted })
        }
        muted={muted}
        pending={pending}
        duration={duration}
        toggle={(id, type, active) =>
          commit({ type, id, until: active ? false : null })
        }
        edit={(r) => open("app", r)}
        move={(id, to, pinned) => commit({ type: "move", id, to, pinned })}
      />
      <p className="hint">
        {grouped
          ? "Drag into a group or drop between groups to keep an app separate. Group mutes preserve individual mutes and pins."
          : "Drag within a section to reorder. Eligible pins play exclusively and ignore app hours."}
      </p>
      <p className="hint">
        {!!(pins.length || mutes.length || mutedCategories.length) && (
          <button onClick={() => commit({ type: "normal" })}>
            Clear pins and mutes
          </button>
        )}
        <Link href="/">Project OS</Link>
      </p>
      {editor?.kind === "app" && (
        <Editor
          catalog={editor.catalog}
          initial={editor.row}
          close={close}
          send={(cmd) => send(cmd, editor.revision)}
        />
      )}
      {editor?.kind === "display" && (
        <DisplayEditor
          initial={state.display}
          close={close}
          send={async (cmd) => {
            await send(cmd, displayRevision.current);
            displayRevision.current++;
          }}
        />
      )}
    </>
  );
}

export default function Manager() {
  const [owner, setOwner] = useState<string | null>();
  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) =>
      setOwner(session?.user.id ?? null),
    );
    return () => subscription.unsubscribe();
  }, []);
  if (!owner)
    return (
      <>
        <AppHeader />
        {owner === undefined ? (
          <p>Checking session…</p>
        ) : (
          <Link href="/login?next=/tidbyt">Sign in to manage Tidbyt</Link>
        )}
      </>
    );
  return <RotationManager key={owner} owner={owner} />;
}
