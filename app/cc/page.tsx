"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import styles from "./cc.module.css";
import { supabase } from "@/lib/supabaseClient";


type CCEntry = {
  id: string;
  user_id: string;
  person_name: string;
  note: string;
  is_archived: boolean;
  archived_at: string | null;
  created_at: string;
};

function formatDateShort(iso: string) {
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function linkify(text: string) {
  // Very small, practical linkifier for http(s) URLs.
  const parts = text.split(/(https?:\/\/[^\s)\]]+)/g);
  return parts.map((p, i) => {
    if (/^https?:\/\//.test(p)) {
      return (
        <a
          key={i}
          href={p}
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-2"
        >
          {p}
        </a>
      );
    }
    return <span key={i}>{p}</span>;
  });
}

const personKey = (name: string) => name.trim().toLowerCase();

export default function CocktailChatterPage() {
  const [entries, setEntries] = useState<CCEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selection, setSelection] = useState("");
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState("");
  const [editText, setEditText] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const composer = useRef<HTMLTextAreaElement>(null);
  const nameField = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const version = ++request.current;
    const result = await supabase.from("cc_entries")
      .select("id,user_id,person_name,note,is_archived,archived_at,created_at")
      .order("created_at", { ascending: false });
    if (version !== request.current) return;
    if (result.error) setError(result.error.message);
    else {
      const rows = result.data ?? [];
      setEntries(rows);
      const first = rows.find(row => !row.is_archived) ?? rows[0];
      if (first) setSelection(previous => previous || personKey(first.person_name));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    // The request updates state only after the database responds.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const channel = supabase.channel("cc_entries_changes")
      .on("postgres_changes", { event: "*", schema: "public", table: "cc_entries" }, load)
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [load]);

  const people = useMemo(() => {
    const groups = new Map<string, { key: string; name: string; active: number; topics: CCEntry[] }>();
    for (const entry of entries) {
      const key = personKey(entry.person_name);
      const group = groups.get(key) ?? { key, name: entry.person_name.trim(), active: 0, topics: [] };
      group.topics.push(entry);
      if (!entry.is_archived) group.active++;
      groups.set(key, group);
    }
    return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [entries]);

  const visiblePeople = people
    .filter(p => showArchived || p.active > 0)
    .map(p => ({ ...p, visibleCount: showArchived ? p.topics.length : p.active }));
  const person = visiblePeople.find(p => p.key === selection) ?? visiblePeople.find(p => p.active > 0) ?? visiblePeople[0];
  const isNew = creating || !person;
  const showComposer = creating || !!person || people.length === 0;
  const draftKey = isNew ? "" : person.key;
  const note = Object.hasOwn(drafts, draftKey) ? drafts[draftKey] : "";
  const topics = isNew ? [] : person.topics.filter(e => showArchived || !e.is_archived);

  function describeCount(count: number) {
    return `${count}${showArchived ? "" : " open"} ${count === 1 ? "topic" : "topics"}`;
  }

  function choose(key: string) {
    setSelection(key);
    setCreating(false);
    setEditing("");
    setError("");
  }

  function newPerson() {
    setCreating(true);
    setEditing("");
    setError("");
    requestAnimationFrame(() => nameField.current?.focus());
  }

  async function saveTopic() {
    const typed = isNew ? newName.trim() : person.name;
    if (!typed || !note.trim() || busy) return;
    const key = personKey(typed);
    const name = people.find(p => p.key === key)?.name ?? typed;
    setBusy(true);
    setError("");
    const result = await supabase.from("cc_entries")
      .insert({ person_name: name, note: note.trim(), is_archived: false, archived_at: null })
      .select().single();
    if (result.error) setError(result.error.message);
    else {
      ++request.current;
      setEntries(rows => [result.data, ...rows.filter(e => e.id !== result.data.id)]);
      setDrafts(prev => ({ ...prev, [draftKey]: "" }));
      if (isNew) setNewName("");
      choose(key);
      requestAnimationFrame(() => composer.current?.focus());
      void load();
    }
    setBusy(false);
  }

  async function updateTopic(id: string, changes: Partial<Pick<CCEntry, "is_archived" | "archived_at" | "note">>) {
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await supabase.from("cc_entries").update(changes).eq("id", id).select().single();
    if (result.error) setError(result.error.message);
    else {
      ++request.current;
      setEntries(rows => rows.map(e => e.id === id ? result.data : e));
      setEditing("");
      void load();
    }
    setBusy(false);
  }

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.header}>
          <h1>CC</h1>
          <Link href="/" className={styles.home}>Home</Link>
        </header>
        {error && <div className={styles.error} role="alert">{error}</div>}
        {loading ? <p role="status">Loading topics…</p> : (
          <div className={styles.layout}>
            <nav className={styles.directory} aria-label="People">
              <div className={styles.bar}>
                <h2>People</h2>
                <button disabled={busy} onClick={newPerson} className={styles.action}>+ New person</button>
              </div>
              <label className={styles.toggle}><input type="checkbox" checked={showArchived}
                onChange={e => setShowArchived(e.target.checked)} /> Show archived</label>
              {visiblePeople.length > 0 && <>
                <select className={styles.picker} aria-label="Choose a person" value={isNew ? "" : person.key}
                  disabled={busy} onChange={e => choose(e.target.value)}>
                  <option disabled value="">Choose a person</option>
                  {visiblePeople.map(p => <option key={p.key} value={p.key}>{p.name} ({describeCount(p.visibleCount)})</option>)}
                </select>
                <div className={styles.names}>
                  {visiblePeople.map(p => <button key={p.key} disabled={busy} aria-pressed={!isNew && person.key === p.key}
                    onClick={() => choose(p.key)}>
                    <span>{p.name}</span><small aria-label={describeCount(p.visibleCount)}>{p.visibleCount}</small>
                  </button>)}
                </div>
              </>}
            </nav>
            <section className={styles.detail} aria-label="Conversation topics">
              {!showComposer ? (
                <p className={styles.empty}>No open topics. Turn on Show archived to see past topics.</p>
              ) : <>
                <div className={styles.title}>
                  <h2>{isNew ? "New person" : person.name}</h2>
                  {!isNew && <p>{describeCount(person.visibleCount)}</p>}
                </div>
                <form className={styles.compose} onSubmit={e => { e.preventDefault(); void saveTopic(); }}>
                  {isNew && <label>Person’s name
                    <input ref={nameField} disabled={busy} required value={newName}
                      onChange={e => setNewName(e.target.value)} />
                  </label>}
                  <label htmlFor="cc-note">New topic</label>
                  <textarea id="cc-note" ref={composer} rows={2} required disabled={busy} value={note}
                    onChange={e => setDrafts({ ...drafts, [draftKey]: e.target.value })} />
                  <div className={styles.actions}>
                    {creating && people.length > 0 && (
                    <button type="button" disabled={busy} onClick={() => { setCreating(false); setError(""); }}>Cancel</button>
                  )}
                    <button className={styles.primary} disabled={busy || !note.trim() || (isNew && !newName.trim())}>Add topic</button>
                  </div>
                </form>
              </>}
              {!isNew && <>
                <div className={styles.bar}>
                  <h3>Topics</h3>
                </div>
                {topics.map(e => (
                  <article key={e.id} className={styles.topic}>
                    {editing === e.id ? <>
                      <textarea aria-label="Edit topic" autoFocus rows={3} disabled={busy} value={editText} onChange={ev => setEditText(ev.target.value)} />
                      <div className={styles.actions}>
                        <button disabled={busy} onClick={() => setEditing("")}>Cancel</button>
                        <button className={styles.primary} disabled={busy || !editText.trim()} onClick={() => updateTopic(e.id, { note: editText.trim() })}>Save</button>
                      </div>
                    </> : <>
                      <p className={styles.note}>{linkify(e.note)}</p>
                      <div className={styles.meta}>
                        <span>{e.is_archived ? "Archived · " : ""}{formatDateShort(e.archived_at || e.created_at)}</span>
                        <div className={styles.actions}>
                          <button disabled={busy} onClick={() => { setEditing(e.id); setEditText(e.note); }}>Edit</button>
                          <button disabled={busy} onClick={() => updateTopic(e.id, {
                            is_archived: !e.is_archived, archived_at: e.is_archived ? null : new Date().toISOString(),
                          })}>{e.is_archived ? "Unarchive" : "Archive"}</button>
                        </div>
                      </div>
                    </>}
                  </article>
                ))}
              </>}
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
