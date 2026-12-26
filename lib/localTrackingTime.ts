export const TRACKING_DAY_START_HOUR = 4;
const EASTERN = "America/New_York";

// Trich stores this day directly. Weed and alcohol store the calendar date and time.
export function trackingDate(localDate: string, localTime: string) {
  if (Number(localTime.split(":")[0]) >= TRACKING_DAY_START_HOUR) return localDate;
  const day = new Date(`${localDate}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

export function localTrackingTime(now = new Date(), timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((value) => value.type === type)!.value;
  const localDate = `${part("year")}-${part("month")}-${part("day")}`;
  const localTime = `${part("hour")}:${part("minute")}:${part("second")}`;
  return {
    localDate,
    localTime,
    timeZone,
    trackingDate: trackingDate(localDate, localTime),
    timestamp: now.toISOString(),
  };
}

export function trichLogFields(now = new Date(), timeZone?: string) {
  const time = localTrackingTime(now, timeZone);
  return {
    occurred_on: time.trackingDate,
    local_date: time.localDate,
    local_time: time.localTime,
    time_zone: time.timeZone,
    submitted_at: time.timestamp,
  };
}

// The Database editor uses Eastern calendar dates and times even for trips.
// Charts and tracking days continue to use the zone where the pull happened.
export function trichEditorValues(day: string, timestamp: string | null) {
  if (!timestamp) return { date: day, time: "" };
  const eastern = localTrackingTime(new Date(timestamp), EASTERN);
  return { date: eastern.localDate, time: eastern.localTime };
}

export function trichEditorFields(date: string, time: string, zone: string | null, original: string | null) {
  if (!date) throw new Error("Choose a date for this pull.");
  if (!time) {
    return { occurred_on: date, submitted_at: null, local_date: null, local_time: null, time_zone: null };
  }
  const clock = time.length === 5 ? time + ":00" : time;
  // Try both sides of an Eastern DST transition. Prefer the original offset
  // during the repeated hour, and reject a skipped hour instead of shifting it.
  const wall = Date.parse(`${date}T${clock}Z`);
  const probes = [wall - 12 * 3600000, wall + 12 * 3600000];
  if (original) probes.unshift(Date.parse(original));
  for (const probe of probes) {
    const instant = new Date(probe);
    instant.setUTCMilliseconds(0);
    const eastern = localTrackingTime(instant, EASTERN);
    const offset = Date.parse(`${eastern.localDate}T${eastern.localTime}Z`) - instant.getTime();
    const candidate = new Date(wall - offset);
    const check = localTrackingTime(candidate, EASTERN);
    if (check.localDate === date && check.localTime === clock) {
      return trichLogFields(candidate, zone || EASTERN);
    }
  }
  throw new Error("That time does not exist on this date in Eastern time. Choose another time.");
}

export function viceLogFields(now = new Date()) {
  const time = localTrackingTime(now);
  return {
    occurred_on: time.localDate,
    occurred_at: time.localTime,
    time_zone: time.timeZone,
    created_at: time.timestamp,
  };
}
