import { memo, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { dec29, modelFor, scoreDraft, winPercent, type Hit } from "./draft";
import styles from "./draft.module.css";

function useStandings(minute: number) {
  const [board, setBoard] = useState(dec29);
  const [status, setStatus] = useState("Dec 29 board");

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12_000);
    let active = true;
    async function update() {
      try {
        const { data, error } = await supabase
          .from("death_draft_picks")
          .select("seat, celebrity:death_draft_celebrities!inner(age, died_at)")
          .gte("celebrity.died_at", "2026-01-01T00:00:00Z")
          .lt("celebrity.died_at", "2027-01-01T00:00:00Z")
          .order("seat")
          .abortSignal(controller.signal)
          .overrideTypes<Hit[], { merge: false }>();
        if (!active) return;
        if (error || !data?.length) throw new Error("Board unavailable");
        const next = scoreDraft(data);
        setBoard(prev => JSON.stringify(prev) === JSON.stringify(next) ? prev : next);
        setStatus("Live");
      } catch {
        if (active) setStatus(prev => prev === "Live" ? "Last update" : prev);
      } finally {
        window.clearTimeout(timeout);
      }
    }
    void update();
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [minute]);

  return { board, status };
}

export default memo(function DraftNight({ minute, visible }: { minute: number; visible: boolean }) {
  const { board, status } = useStandings(minute);
  const model = useMemo(() => modelFor(board), [board]);
  const odds = winPercent(model, minute * 60_000);
  const [leader, runnerUp] = model.standings;
  const tied = model.standings.filter(player => player.deaths === leader.deaths);
  const deadHeat = runnerUp.deaths === leader.deaths && runnerUp.total === leader.total;

  return (
    <section className={styles.broadcast} aria-hidden={!visible}>
      <div className={styles.panel}>
        <header className={styles.strap}>
          <span className={styles.bug}>CDD</span>
          <span>Celebrity Death Draft <b>2026</b></span>
          <span className={styles.status} data-live={status === "Live"}>{status}</span>
        </header>
        <h2 className={styles.call}>Too early to call</h2>
        <div className={styles.headline}>
          <div>
            <small>{deadHeat ? "Tied for first" : "Leading"}</small>
            <strong>{leader.name}</strong>
          </div>
          <div>
            <small>Chance to win</small>
            <strong>{odds.toFixed(3)}<span>%</span></strong>
          </div>
        </div>
        <div className={styles.standings}>
          {tied.length > 1 ? (
            <>
              <div>{leader.deaths} deaths each <small>Lowest avg. age wins</small></div>
              {tied.map(player => (
                <span key={player.name}>{player.name} <b>{(player.total / player.deaths).toFixed(2)}</b></span>
              ))}
            </>
          ) : (
            <>
              <div>Standings <small>Confirmed deaths</small></div>
              {model.standings.slice(0, 3).map(player => (
                <span key={player.name}>{player.name} <b>{player.deaths}</b></span>
              ))}
            </>
          )}
        </div>
      </div>
    </section>
  );
});
