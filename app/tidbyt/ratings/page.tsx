"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { scores } from "@/lib/tidbyt/ratings.mjs";
import { previewDevice } from "../preview";

export default function Ratings() {
  const [owner, setOwner] = useState<string | null>();
  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_, session) =>
      setOwner(session?.user.id ?? null),
    );
    return () => subscription.unsubscribe();
  }, []);
  return (
    <main className="min-h-dvh bg-[#101114] text-white px-6 py-10">
      <div className="mx-auto max-w-md">
        <Link className="text-sm text-neutral-300" href="/tidbyt">
          ‹ Tidbyt
        </Link>
        <h1 className="text-3xl font-bold mt-6 mb-9">Ratings</h1>
        {owner ? (
          <Controls key={owner} owner={owner} />
        ) : owner === null ? (
          <Link href="/login?next=/tidbyt/ratings">Sign in to rate</Link>
        ) : (
          "Loading…"
        )}
      </div>
    </main>
  );
}

function Controls({ owner }: { owner: string }) {
  const [values, setValues] = useState<number[]>();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("Loading…");
  useEffect(() => {
    const device = previewDevice(owner);
    let active = true;
    device
      .load()
      .then((state) => {
        if (!active) return;
        const row = state.rows.find((r) => r.app === "ratings");
        if (!row) return setMessage("Ratings isn’t in the rotation.");
        setValues(scores(row.name));
        setMessage("");
      })
      .catch(() => {
        if (active) setMessage("Couldn’t load ratings. Refresh to retry.");
      });
    return () => {
      active = false;
      device.close();
    };
  }, [owner]);
  async function send() {
    if (!values || saving) return;
    setSaving(true);
    setMessage("Sending…");
    const device = previewDevice(owner);
    try {
      const { rows, revision } = await device.load();
      const row = rows.find((r) => r.app === "ratings");
      if (!row) throw Error("Ratings isn’t in the rotation.");
      const name = `Ratings · R: ${values[0]} S: ${values[1]}`;
      await device.load({
        revision,
        command: { type: "save", row: { ...row, name } },
      });
      setMessage("Saved for the next Ratings turn.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Couldn’t save. Try again.");
    } finally {
      device.close();
      setSaving(false);
    }
  }
  return (
    <>
      {values && (
        <>
          {["Ryan", "Scoot"].map((name, i) => (
            <label
              key={name}
              className="mb-8 block"
              style={{ color: i ? "#ff9d3d" : "#40d7fe" }}
            >
              <span className="flex items-center justify-between text-xl font-semibold">
                {name}
                <output className="text-4xl tabular-nums">{values[i]}</output>
              </span>
              <input
                type="range"
                className="w-full h-12 block cursor-pointer"
                style={{ accentColor: "currentColor" }}
                aria-label={name}
                min={-100}
                max={100}
                step={1}
                value={values[i]}
                disabled={saving}
                onChange={(e) => {
                  const next = [...values];
                  next[i] = e.target.valueAsNumber;
                  setValues(next);
                  setMessage("");
                }}
              />
              <span
                className="flex justify-between text-sm text-neutral-400"
                aria-hidden="true"
              >
                <span>−100</span>
                <span>0</span>
                <span>100</span>
              </span>
            </label>
          ))}
          <button
            disabled={saving}
            onClick={send}
            className="w-full py-4 rounded-2xl bg-white font-bold text-black disabled:opacity-50"
          >
            Send to Tidbyt
          </button>
        </>
      )}
      <p className="text-center mt-4 text-neutral-300" role="status">
        {message}
      </p>
    </>
  );
}
