"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { finalSeconds, bulletinDuration, displayAt, toggleBulletin, toggleMemorial, type Preview, type Rehearsal } from "./clock";
import Tribute from "./Tribute";
import Midnight from "./Midnight";
import Bulletin from "./Bulletin";
import DraftNight from "./DraftNight";
import Projection from "./Projection";
import styles from "./new-years.module.css";

function TimeUnit({ value, label, digits = 2 }: { value: number; label: string; digits?: number }) {
  return (
    <div className={styles.unit}>
      <span>{String(value).padStart(digits, "0")}</span>
      <small>{label}</small>
    </div>
  );
}

function ClockDigits({ seconds }: { seconds: number }) {
  const days = Math.floor(seconds / 86400);
  return (
    <>
      {days > 0 && (
        <>
          <TimeUnit value={days} label={days === 1 ? "Day" : "Days"} digits={1} />
          <i />
        </>
      )}
      <TimeUnit value={Math.floor(seconds / 3600) % 24} label="Hours" />
      <i />
      <TimeUnit value={Math.floor(seconds / 60) % 60} label="Minutes" />
      <i />
      <TimeUnit value={seconds % 60} label="Seconds" />
    </>
  );
}

function BrianCountdown({ seconds, visible }: { seconds: number; visible: boolean }) {
  return (
    <section className={styles.brian} aria-hidden={!visible}>
      <h2>Countdown to Brian Carroll Day</h2>
      <div className={styles.brianTimer} data-days={seconds >= 86400} role="timer" aria-label="Time until Brian Carroll Day">
        <ClockDigits seconds={seconds} />
      </div>
    </section>
  );
}

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function YearProgress({ percent, visible }: { percent: number; visible: boolean }) {
  return (
    <section className={styles.progress} aria-hidden={!visible}>
      <div className={styles.readout} aria-hidden="true">
        <span>{percent.toFixed(3)}</span><span>%</span>
      </div>
      <h2>Of 2026 complete</h2>
      <div className={styles.track} role="progressbar" aria-label="2026 complete" aria-valuenow={percent}>
        <div className={styles.fill} style={{ width: percent + "%" }} />
      </div>
      <div className={styles.months} aria-hidden="true">
        {months.map(month => <span key={month}>{month}</span>)}
      </div>
    </section>
  );
}

function BallDrop({ midnightAt }: { midnightAt: number | null }) {
  const ball = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Re-sync on return from sleep, and ease back up after each landing.
    const drop = ball.current!.animate([
      { transform: "translateY(0)", offset: 0 },
      { transform: "translateY(100%)", offset: 0.95, easing: "ease-in-out" },
      { transform: "translateY(0)", offset: 1 },
    ], { duration: 60000, iterations: Infinity });
    function sync() {
      drop.currentTime = (Date.now() - ((midnightAt ?? 0) % 60000) + 57000) % 60000;
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      drop.cancel();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [midnightAt]);

  return (
    <div className={styles.mast} aria-hidden="true">
      <div className={styles.drop} ref={ball}>
        <div className={styles.crystal}>
          <i /><i /><i />
        </div>
      </div>
    </div>
  );
}

async function toggleFullscreen() {
  if (document.fullscreenElement) await document.exitFullscreen();
  else await document.documentElement.requestFullscreen();
}

function Controls() {
  const [visible, setVisible] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    let timeout: number;
    let lock: WakeLockSentinel | undefined;
    let disposed = false;

    async function keepAwake() {
      if (document.hidden || !navigator.wakeLock || (lock && !lock.released)) return;
      try {
        lock = await navigator.wakeLock.request("screen");
        if (disposed) await lock.release();
      } catch {
        // Low power mode and browser settings may disallow a wake lock.
      }
    }
    function show() {
      setVisible(true);
      window.clearTimeout(timeout);
      timeout = window.setTimeout(() => setVisible(false), 2200);
    }
    function change() {
      setFullscreen(!!document.fullscreenElement);
      setVisible(false);
    }
    function keydown(event: KeyboardEvent) {
      if (event.key.toLowerCase() === "f" && !event.repeat && !event.metaKey &&
          !event.ctrlKey && !event.altKey && document.fullscreenEnabled) {
        void toggleFullscreen();
      }
    }
    void keepAwake();
    window.addEventListener("pointermove", show);
    window.addEventListener("pointerdown", show);
    window.addEventListener("keydown", keydown);
    document.addEventListener("fullscreenchange", change);
    document.addEventListener("visibilitychange", keepAwake);
    return () => {
      disposed = true;
      void lock?.release();
      window.clearTimeout(timeout);
      window.removeEventListener("pointermove", show);
      window.removeEventListener("pointerdown", show);
      window.removeEventListener("keydown", keydown);
      document.removeEventListener("fullscreenchange", change);
      document.removeEventListener("visibilitychange", keepAwake);
    };
  }, []);

  return (
    <nav className={styles.controls} data-visible={visible} aria-label="Display">
      {!fullscreen && (
        <Link href="/" aria-label="Back to RyanOS" title="Back to RyanOS">
          <svg viewBox="0 0 24 24"><path d="m14 5-7 7 7 7" /></svg>
        </Link>
      )}
      <button
        type="button"
        title={fullscreen ? "Exit full screen (F)" : "Full screen (F)"}
        aria-label={fullscreen ? "Exit full screen" : "Full screen"}
        onClick={() => void toggleFullscreen()}
      >
        <svg viewBox="0 0 24 24">
          <path d={fullscreen ? "M9 3v6H3m12-6v6h6M9 21v-6H3m12 6v-6h6" : "M9 3H3v6m12-6h6v6M9 21H3v-6m12 6h6v-6"} />
        </svg>
      </button>
    </nav>
  );
}

export default function Countdown({ children }: { children: React.ReactNode }) {
  const [frame, setFrame] = useState<ReturnType<typeof displayAt> | null>(null);
  const seconds = frame?.seconds;

  useEffect(() => {
    let timeout: number;
    let preview: Preview | undefined;
    let rehearsal: Rehearsal | undefined;
    let cue: number | undefined;
    let memorialCue: number | undefined;
    function tick() {
      window.clearTimeout(timeout);
      const now = Date.now();
      if (cue !== undefined && now >= cue + bulletinDuration) cue = undefined;
      const next = displayAt(now, preview, rehearsal, cue, memorialCue);
      setFrame(next);
      if (!next.rehearsing) rehearsal = undefined;
      let delay = 1000 - ((now - (rehearsal?.start ?? 0)) % 1000);
      if (next.memorial) delay = Math.min(delay, next.memorial.nextIn);
      else memorialCue = undefined;
      if (cue !== undefined) {
        const end = cue + bulletinDuration;
        const boundary = now < cue ? cue : now < end - 1000 ? end - 1000 : end;
        delay = Math.min(delay, boundary - now);
      }
      timeout = window.setTimeout(tick, delay);
    }
    function switchView(event: KeyboardEvent) {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      const letter = event.key.toLowerCase();
      if (letter === "i" && !rehearsal && cue === undefined) {
        memorialCue = toggleMemorial(Date.now(), memorialCue);
        tick();
        return;
      }
      if (letter === "b" && !rehearsal && memorialCue === undefined) {
        cue = toggleBulletin(Date.now(), cue);
        tick();
        return;
      }
      if (letter === "p" || letter === "m") {
        cue = undefined;
        memorialCue = undefined;
        const key = letter === "m" && event.shiftKey ? "shift+m" : letter;
        rehearsal = rehearsal?.key === key ? undefined : { key, start: Date.now() };
        preview = undefined;
        tick();
        return;
      }
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      const { minute, slot, slots, locked, bulletinAt } = displayAt(Date.now(), preview, rehearsal, cue);
      if (locked || bulletinAt !== null || memorialCue !== undefined) return;
      const direction = event.key === "ArrowRight" ? 1 : -1;
      preview = { minute, slot: (slot + direction + slots) % slots };
      tick();
    }
    tick();
    window.addEventListener("keydown", switchView);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("keydown", switchView);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  const midnight = frame?.showMidnight;
  // Precompute the flights and the gold plate before the camera moves.
  const warmingUp = frame?.midnightAt != null && frame.seconds <= finalSeconds + 5;
  const showClock = !midnight || (!frame.countUp && seconds === finalSeconds);
  return (
    <div
      data-view={frame?.view}
      data-midnight={midnight}
      data-docked={!!frame && frame.view !== "countdown" && !frame.returning}
      data-returning={frame?.returning}
    >
      {(midnight || warmingUp) && (
        <Midnight key={frame.midnightAt} midnightAt={frame.midnightAt!} remaining={frame.countUp ? 0 : frame.seconds} />
      )}
      {showClock && children}
      {showClock && seconds !== undefined && (
        <div className={styles.timer} role="timer" aria-label={frame?.countUp ? "Time since midnight in New York" : "Time until midnight in New York"}>
          <ClockDigits seconds={seconds} />
        </div>
      )}
      {frame && <YearProgress percent={frame.progress} visible={frame.view === "progress"} />}
      {frame && <BrianCountdown seconds={frame.brianSeconds} visible={frame.view === "brian"} />}
      {!midnight && <BallDrop midnightAt={frame?.midnightAt ?? null} />}
      {frame && <DraftNight minute={frame.minute} visible={frame.view === "draft"} />}
      <Projection visible={frame?.view === "winner"} launchMs={frame?.launchMs ?? null} />
      {frame?.bulletinAt != null && <Bulletin start={frame.bulletinAt} />}
      {frame?.memorial && <Tribute slide={frame.memorial.slide} />}
      <Controls />
    </div>
  );
}
