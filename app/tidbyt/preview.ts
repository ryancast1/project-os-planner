import { supabase } from "@/lib/supabaseClient";
import {
  tidbytDevice,
  type Command,
  type Placement,
  type Rotation,
} from "@/lib/tidbyt/rotation";

export function previewDevice(owner: string) {
  const controller = new AbortController();
  async function load(change?: {
    revision: number;
    command: Command;
  }): Promise<Rotation> {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.user.id !== owner)
      throw Error("Sign in again to manage Tidbyt.");
    const { data, error } = await supabase
      .rpc("tidbyt_manage", {
        target: tidbytDevice,
        expected: change?.revision ?? null,
        cmd: change?.command ?? { type: "list" },
      })
      .abortSignal(
        AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      );
    if (error) {
      if (error.code === "42501")
        throw Error("This account cannot manage this Tidbyt.");
      if (error.code === "40001")
        throw Error("Rotation changed. Reopen and try again.");
      if (error.code === "P0001") throw Error(error.message);
      throw Error("Couldn’t sync Tidbyt. Check your connection and try again.");
    }
    const state: Rotation = data;
    const defaults = new Map(
      state.catalog.map((a) => [a.id, a.defaultCategory]),
    );
    for (const row of state.rows)
      row.category ??= defaults.get(row.app) ?? "Fun";
    return state;
  }
  return { load, close: () => controller.abort() };
}

async function requestFrame(path: string, body: object, signal: AbortSignal) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw Error("Sign in to preview.");
  const res = await fetch("/api/tidbyt/" + path, {
    method: "POST",
    signal,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + session.access_token,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok)
    throw Error(
      res.status === 401 ? "Sign in to preview." : "Preview failed. Try again.",
    );
  return res;
}

export async function nflGames(
  signal: AbortSignal,
): Promise<{ id: string; label: string }[]> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw Error("Sign in to load games.");
  const res = await fetch("/api/tidbyt/nfl", {
    signal,
    headers: { Authorization: "Bearer " + session.access_token },
  });
  if (!res.ok) throw Error("Couldn’t load games.");
  return res.json();
}

export async function renderPreview(
  row: Placement,
  signal: AbortSignal,
  version: number,
) {
  const res = await requestFrame("preview", { row, version }, signal);
  if (res.status === 204) return null;
  return {
    image: await res.blob(),
    dataAt: Number(res.headers.get("X-Tidbyt-Data-At")) || null,
    timer: res.headers.get("X-Tidbyt-Timer"),
    seconds: Number(res.headers.get("X-Tidbyt-Seconds")),
    marketAt: Number(res.headers.get("X-Tidbyt-Market-At")) || null,
    rainAt: Number(res.headers.get("X-Tidbyt-Rain-At")) || null,
  };
}

export async function simulate(signal: AbortSignal) {
  const res = await requestFrame("next", {}, signal);
  return {
    image: await res.blob(),
    dataAt: Number(res.headers.get("X-Tidbyt-Data-At")) || null,
    marketAt: Number(res.headers.get("X-Tidbyt-Market-At")) || null,
    rainAt: Number(res.headers.get("X-Tidbyt-Rain-At")) || null,
    clock: res.headers.get("X-Tidbyt-Night") === "clock",
    id: res.headers.get("X-Tidbyt-Placement"),
    seconds: Number(res.headers.get("Tronbyt-Dwell-Secs")),
    brightness: Number(res.headers.get("Tronbyt-Brightness")),
  };
}
