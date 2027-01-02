export const ranges = {
  Today: { scale: "max", seconds: 300, months: 0, label: "Since midnight" },
  "6H": { scale: "max", seconds: 300, hours: 6, label: "Last 6 hours" },
  "1D": { scale: "max", seconds: 300, hours: 24, label: "Last 24 hours" },
  "7D": { scale: "30min", seconds: 1800, hours: 168, label: "Last 7 days" },
  "1M": { scale: "1hour", seconds: 3600, months: 1, label: "Last month" },
  "3M": { scale: "1day", seconds: 86400, months: 3, label: "Last 3 months" },
  "6M": { scale: "1day", seconds: 86400, months: 6, label: "Last 6 months" },
  "1Y": { scale: "1day", seconds: 86400, months: 12, label: "Last year" },
} as const;

export type RangeKey = keyof typeof ranges;
export const sensors = ["Temperature", "Humidity", "Pressure", "CO2"] as const;
export type Point = { time: number; values: (number | null)[] };
export type HomeData = {
  range: RangeKey;
  offset: number;
  anchor: number;
  fetchedAt: number;
  timezone: string;
  start: number;
  end: number;
  current: Point;
  points: Point[];
  historyError: boolean;
};

// Use the station's wall clock, even when the viewer or server is elsewhere.
// All API timestamps are Unix seconds. Recheck the offset at the target date
// because the UTC offset at midnight may differ from the one at noon.
export function historyWindow(range: RangeKey, anchor: number, timezone: string, offset = 0) {
  const config = ranges[range];
  if ("hours" in config) {
    const duration = config.hours * 3600;
    const end = anchor - offset * duration;
    return { start: end - duration, end };
  }
  const clock = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "numeric", day: "numeric",
    hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23",
  });
  function wallTime(seconds: number) {
    const fields = Object.fromEntries(clock.formatToParts(seconds * 1000).map(p => [p.type, Number(p.value)]));
    return Date.UTC(fields.year, fields.month - 1, fields.day, fields.hour, fields.minute, fields.second) / 1000;
  }
  const now = wallTime(anchor);
  const { months, scale } = config;

  // Derive every boundary from the original date so going through February
  // doesn't permanently move a March 31 anchor to the 28th.
  function boundary(page: number) {
    const target = new Date(now * 1000);
    if (range === "Today") {
      target.setUTCDate(target.getUTCDate() + 1 - page);
    } else {
      const day = target.getUTCDate();
      target.setUTCMonth(target.getUTCMonth() - page * months + 1, 0);
      target.setUTCDate(Math.min(day, target.getUTCDate()));
      // Count today as the final daily bucket.
      if (scale === "1day") target.setUTCDate(target.getUTCDate() + 1);
    }
    if (scale !== "1hour") target.setUTCHours(0, 0, 0, 0);
    const local = target.getTime() / 1000;
    const guess = local + anchor - now;
    return guess + local - wallTime(guess);
  }
  // Netatmo includes date_end. Stop before the next day's midnight.
  return {
    start: boundary(offset + 1),
    end: offset === 0 ? anchor : boundary(offset) - (scale === "1hour" ? 0 : 1),
  };
}

export function measurements(body: Record<string, unknown>, start: number, end: number, daily: boolean): Point[] {
  return Object.entries(body).flatMap(([stamp, row]) => {
    const time = Number(stamp);
    if (!Number.isFinite(time) || time < start || time > end || !Array.isArray(row)) return [];
    const values = Array.from({ length: daily ? 8 : 4 }, (_, i) => Number.isFinite(row[i]) ? row[i] : null);
    return [{ time, values }];
  }).sort((a, b) => a.time - b.time);
}
