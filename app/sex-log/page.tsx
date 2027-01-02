"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import EntryForm from "./EntryForm";
import { groupEntries, partnerNames, updateHistory, type Entry } from "./entries";
import styles from "./log.module.css";

const fields = "id,occurred_at,type,partner_name,rating,notes";
type Change = { remove: string } | { save: Omit<Entry, "id">; id?: string } | { solo: true };

function changeEntry(owner: string, change: Change) {
  const table = supabase.from("sex_log");
  // Pin writes to the displayed account, even if another tab switches users.
  if ("remove" in change) return table.delete().eq("user_id", owner).eq("id", change.remove);
  if ("solo" in change) {
    return table.insert({ type: "solo", user_id: owner, occurred_at: new Date().toISOString() });
  }
  if (change.id) return table.update(change.save).eq("user_id", owner).eq("id", change.id);
  return table.insert({ ...change.save, user_id: owner });
}

export default function SexLogPage() {
  const [owner, setOwner] = useState<string | null>(null);
  const router = useRouter();

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_, session) => {
      setOwner(session?.user.id ?? null);
      if (!session) router.replace("/login?next=/sex-log");
    });
    return () => data.subscription.unsubscribe();
  }, [router]);

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.header}>
          <h1>Sex Log</h1>
          <Link href="/">Home</Link>
        </header>
        {owner && <Log key={owner} owner={owner} />}
      </div>
    </main>
  );
}

function Log({ owner }: { owner: string }) {
  const [rows, setRows] = useState<Entry[] | null>(null);
  const pending = useRef<AbortController | null>(null);
  const [revision, setRevision] = useState(0);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [undo, setUndo] = useState<string | null>(null);
  const [editor, setEditor] = useState<Entry | "new" | null>(null);
  const groups = useMemo(() => groupEntries(rows ?? []), [rows]);
  const names = useMemo(() => partnerNames(rows ?? []), [rows]);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const clock = useMemo(() => new Intl.DateTimeFormat("en-US", {
    hour: "numeric", minute: "2-digit", timeZone: zone,
  }), [zone]);

  useEffect(() => {
    const refresh = () => setRevision(value => value + 1);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    pending.current = controller;
    async function load() {
      const all: Entry[] = [];
      const size = 500;
      // Include older names and entries beyond the Data API's row limit.
      while (!controller.signal.aborted) {
        const { data, error } = await supabase.from("sex_log").select(fields)
          .eq("user_id", owner).order("occurred_at", { ascending: false })
          .order("id", { ascending: false }).range(all.length, all.length + size - 1)
          .abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (error) {
          setFailed(true);
          return;
        }
        all.push(...data);
        if (data.length < size) break;
      }
      setRows(all);
      setFailed(false);
    }
    void load().finally(() => {
      if (pending.current === controller) pending.current = null;
    });
    return () => controller.abort();
  }, [owner, revision]);

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(null), 5500);
    return () => window.clearTimeout(timer);
  }, [undo]);

  function open(entry: Entry | "new" | null) {
    setUndo(null);
    setError("");
    setEditor(entry);
  }

  async function write(change: Change) {
    if (busy) return;
    setBusy(true);
    setError("");
    setUndo(null);
    try {
      const { data, error } = await changeEntry(owner, change).select(fields).single();
      if (error) throw error;
      setRows(current => updateHistory(current ?? [], data, "remove" in change));
      // A read started before this write could overwrite the change.
      if (pending.current || failed) {
        pending.current?.abort();
        setRevision(value => value + 1);
      }
      if ("solo" in change) setUndo(data.id);
      setEditor(null);
    } catch {
      setError("remove" in change ? "Couldn’t delete entry. Try again." : "Couldn’t save entry. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className={styles.quick}>
        <button disabled={busy} onClick={() => write({ solo: true })}>
          <strong>S</strong>Solo
        </button>
        <button disabled={busy} onClick={() => open("new")}>
          <strong>P</strong>Partnered
        </button>
      </div>
      {!editor && error && <p role="alert">{error}</p>}
      <section className={styles.history} aria-label="History">
        {failed ? (
          <p role="alert">Couldn’t load history. <button onClick={() => setRevision(value => value + 1)}>Retry</button></p>
        ) : !rows?.length && <p>{rows ? "No entries yet" : "Loading…"}</p>}
        {groups.map(([day, entries]) => (
          <div key={day}>
            <h2><time dateTime={day}>{new Date(day + "T12:00").toLocaleDateString("en-US", {
              weekday: "long", month: "short", day: "numeric",
              year: day.startsWith(String(new Date().getFullYear())) ? undefined : "numeric",
            })}</time></h2>
            {entries.map(row => (
              <button key={row.id} className={styles.row} disabled={busy} onClick={() => open(row)}>
                <time dateTime={row.occurred_at}>{clock.format(new Date(row.occurred_at))}</time>
                <b aria-label={row.type}>{row.type === "solo" ? "S" : "P"}</b>
                <span className={styles.name}>{row.partner_name}</span>
                {row.rating && <span aria-label={row.rating + " stars"} className={styles.rating}>{"★".repeat(row.rating)}</span>}
                {row.notes && (
                  <svg role="img" aria-label="Has notes" width="16" height="16" viewBox="0 0 20 20"
                    fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
                    <path d="M3 2.5h14V13l-4.5 4.5H3zM12 17v-5h5M6 6h8M6 9h6"/>
                  </svg>
                )}
                <span className={styles.arrow} aria-hidden>›</span>
              </button>
            ))}
          </div>
        ))}
      </section>
      <div role="status">
        {undo && <div className={styles.toast}>Logged<button onClick={() => write({ remove: undo })}>Undo</button></div>}
      </div>
      {editor && (
        <EntryForm entry={editor === "new" ? null : editor} names={names} busy={busy} error={error}
          onClose={() => open(null)} onSave={save => write({ save, id: editor === "new" ? undefined : editor.id })}
          onDelete={remove => write({ remove })} />
      )}
    </>
  );
}
