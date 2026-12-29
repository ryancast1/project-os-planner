import { useCallback, useEffect, useRef, useState } from "react";
import {
  type Command,
  type Rotation,
  validateDuration,
} from "@/lib/tidbyt/rotation";
import { previewDevice } from "./preview";

export function useDevice(owner: string) {
  const [state, setState] = useState<Rotation>();
  const [notice, setNotice] = useState({ text: "", error: false });
  const [pending, setPending] = useState<Record<string, number>>({});
  const device = useRef<ReturnType<typeof previewDevice> | null>(null);
  const current = useRef<Rotation | undefined>(undefined);
  const changes = useRef<Record<string, number>>({});
  const timer = useRef<number | undefined>(undefined);
  const queue = useRef(Promise.resolve());
  const report = useCallback(
    (text: string, error = false) => setNotice({ text, error }),
    [],
  );
  const submit = useCallback(
    (command?: Command, expected?: number) => {
      const db = device.current;
      const work = async () => {
        if (!db || device.current !== db) return;
        const before = current.current;
        try {
          const result = await db.load(
            command && before
              ? { revision: expected ?? before.revision, command }
              : undefined,
          );
          if (device.current !== db) return;
          current.current = result;
          setState(result);
          if (!command)
            setNotice((old) => (old.error ? { text: "", error: false } : old));
          if (command)
            report(
              command.type === "remove"
                ? "Removed from your rotation."
                : command.type === "move"
                  ? "Order saved."
                  : "Saved.",
            );
        } catch (error) {
          if (device.current !== db) return;
          report(
            error instanceof Error ? error.message : "Could not save.",
            true,
          );
          if (command) {
            const latest = await db.load();
            if (device.current !== db) return;
            current.current = latest;
            setState(latest);
          }
          throw error;
        }
      };
      const result = queue.current.then(work);
      queue.current = result.catch(() => {});
      return result;
    },
    [report],
  );
  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    const seconds = changes.current;
    if (!Object.keys(seconds).length) {
      await queue.current;
      return current.current;
    }
    changes.current = {};
    try {
      await submit({ type: "duration", seconds });
      return current.current;
    } finally {
      setPending({ ...changes.current });
    }
  }, [submit]);
  useEffect(() => {
    const db = previewDevice(owner);
    device.current = db;
    const refresh = () => {
      if (!document.hidden && !Object.keys(changes.current).length)
        void submit().catch(() => {});
    };
    const interval = window.setInterval(refresh, 30000);
    const visibility = () => {
      if (document.hidden) void flush().catch(() => {});
      else refresh();
    };
    refresh();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", visibility);
      void flush()
        .catch(() => {})
        .finally(db.close);
    };
  }, [owner, flush, submit]);
  useEffect(() => {
    if (!state?.expiry) return;
    const ms = state.expiry - Date.now() + 100;
    if (ms <= 0 || ms > 2147483647) return;
    const expiry = window.setTimeout(() => {
      if (!document.hidden && !Object.keys(changes.current).length)
        void submit().catch(() => {});
    }, ms);
    return () => clearTimeout(expiry);
  }, [state?.expiry, submit]);
  function duration(id: string, value: number) {
    try {
      validateDuration(value);
    } catch (e) {
      report((e as Error).message, true);
      return;
    }
    changes.current[id] = value;
    setPending({ ...pending, [id]: value });
    report("Saving…");
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush().catch(() => {}), 400);
  }
  async function send(command: Command, expected?: number) {
    await flush();
    await submit(command, expected);
  }
  return { state, notice, report, pending, duration, flush, send };
}
