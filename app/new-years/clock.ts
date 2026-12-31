import { memorialAt, memorialDuration } from "./memoriam";

const eastern = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function secondsIntoDay(time: number) {
  const [hour, minute, second] = eastern.format(time).split(":").map(Number);
  return hour * 3600 + minute * 60 + second;
}

export function countdownSeconds(time: number, elapsed = secondsIntoDay(time)) {
  if (elapsed === 0) return 0;

  // At the nominal midnight, a DST shift can put the clock an hour either side.
  const remaining = 86400 - elapsed;
  const offset = secondsIntoDay(time + remaining * 1000);
  return remaining - (offset > 43200 ? offset - 86400 : offset);
}

// Both New Year's midnights are on Eastern Standard Time.
const start2026 = Date.parse("2026-01-01T00:00:00-05:00");
const end2026 = Date.parse("2027-01-01T00:00:00-05:00");
const brianCarrollDay = Date.parse("2027-01-02T00:00:00-05:00");

export function yearProgress(time: number) {
  // Count completed 0.001% steps so 100.000% never appears before midnight.
  const step = (end2026 - start2026) / 100_000;
  const elapsed = Math.max(0, Math.min(end2026, time) - start2026);
  return Math.floor(elapsed / step) / 1000;
}

const views = ["countdown", "draft", "countdown", "progress"] as const;
const overnight = ["countdown", "winner"] as const;
const eveningWithBrian = [...views, "countdown", "brian"] as const;
const overnightWithBrian = [...overnight, "countdown", "brian"] as const;
export type Preview = { minute: number; slot: number };
export const finalSeconds = 60;
const cueDelay = 10_000;
const countdownLock = 4 * 60;
export const bulletinDuration = 30_000;
const rehearsalOffsets = {
  m: -15_000,
  "shift+m": -(finalSeconds + 5) * 1000,
  p: 60_000,
};
export type Rehearsal = { key: keyof typeof rehearsalOffsets; start: number };

// A second press cancels the cue. Leave the live finale and projection uninterrupted.
function toggleCue(time: number, current: number | undefined, duration: number, reserve: number) {
  if (current !== undefined && time < current + duration) return undefined;
  const elapsed = secondsIntoDay(time) * 1000 + time % 1000;
  if (elapsed < 120_000 || elapsed + cueDelay + duration > (86400 - reserve) * 1000) {
    return undefined;
  }
  return time + cueDelay;
}

export function toggleBulletin(time: number, current?: number) {
  return toggleCue(time, current, bulletinDuration, finalSeconds);
}

export function toggleMemorial(time: number, current?: number) {
  return toggleCue(time, current, memorialDuration, countdownLock);
}

export function displayAt(time: number, preview?: Preview, rehearsal?: Rehearsal, cue?: number, memorialCue?: number) {
  const realElapsed = secondsIntoDay(time);
  // All rehearsals finish at 00:02:15. Never replace the real midnight show.
  const elapsed = rehearsal ? time - rehearsal.start : -1;
  const simulatedMs = rehearsal ? elapsed + rehearsalOffsets[rehearsal.key] : 0;
  const rehearsing = elapsed >= 0 && simulatedMs < 135_000 &&
    realElapsed >= 120 && realElapsed < 86400 - countdownLock;
  // Only move the show clock. Progress and draft odds keep their live values.
  const realSeconds = realElapsed >= 86400 - countdownLock ? realElapsed - 86400 : realElapsed;
  const showMs = rehearsing ? simulatedMs : realSeconds * 1000 + time % 1000;
  const sinceMidnight = Math.floor(showMs / 1000);
  const countUp = sinceMidnight >= 0 && sinceMidnight < 6 * 3600;
  const seconds = sinceMidnight < 6 * 3600 ? Math.abs(sinceMidnight) : countdownSeconds(time, sinceMidnight);
  // This countdown has a fixed target, independent of the nightly reset.
  const brianSeconds = Math.max(0, Math.ceil((brianCarrollDay - time) / 1000));
  const rotation = countUp
    ? (brianSeconds ? overnightWithBrian : overnight)
    : (brianSeconds ? eveningWithBrian : views);
  const minute = Math.floor(time / 60_000);
  // Each New York hour starts on slot zero. A manual preview lasts only
  // until the next clock minute, even after a background tab wakes up.
  const locked = sinceMidnight < 120;
  const scheduledSlot = Math.floor(Math.max(0, sinceMidnight) / 60) % rotation.length;
  const slot = !locked && preview?.minute === minute ? preview.slot : scheduledSlot;
  // The cue and live clock have independent boundaries, even for a mid-second keypress.
  const bulletinMs = cue === undefined ? -1 : time - cue;
  const inBulletin = cue !== undefined && bulletinMs >= 0 && bulletinMs < bulletinDuration;
  const returning = inBulletin && bulletinMs >= bulletinDuration - 1000 && rotation[slot] === "countdown";
  const view = inBulletin ? "bulletin" : rotation[slot];
  const launchMs = sinceMidnight >= 60 && sinceMidnight < 120 ? showMs - 60_000 : null;
  // Keep the celebration behind the opening wipe until it covers the screen.
  // A standalone P rehearsal starts directly on the opener.
  const handoff = sinceMidnight === 60 && !(rehearsing && rehearsal?.key === "p");
  const midnightAt = sinceMidnight < 60 || handoff ? time - showMs : null;
  return {
    seconds, brianSeconds, countUp, minute, slot, locked, slots: rotation.length, view, launchMs,
    bulletinAt: inBulletin ? cue : null, returning,
    memorial: locked || rehearsing || inBulletin ? null : memorialAt(time, memorialCue),
    midnightAt, showMidnight: midnightAt !== null && sinceMidnight >= -finalSeconds,
    rehearsing, progress: yearProgress(time),
  };
}
