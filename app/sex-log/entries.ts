import { trackingDate } from "../../lib/localTrackingTime";
import { localDateTime } from "../../lib/planSchedule";

export type Entry = {
  id: string;
  occurred_at: string;
  type: "solo" | "partnered";
  partner_name: string | null;
  rating: number | null;
  notes: string | null;
};

export function localMinute(timestamp: string) {
  return localDateTime(timestamp).slice(0, 16);
}

export function editedTimestamp(value: string, original: string) {
  // Preserve seconds and the original offset during a repeated DST hour.
  if (value === localMinute(original)) return original;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const timestamp = date.toISOString();
  // A skipped local time would otherwise silently move forward an hour.
  return localMinute(timestamp) === value ? timestamp : null;
}

export function groupEntries(rows: Entry[]) {
  const groups = new Map<string, Entry[]>();
  for (const row of rows) {
    const [date, time] = localDateTime(row.occurred_at).split("T");
    const day = trackingDate(date, time);
    const group = groups.get(day);
    if (group) group.push(row);
    else groups.set(day, [row]);
  }
  return Array.from(groups);
}

export function updateHistory(rows: Entry[], entry: Entry, removed: boolean) {
  const next = rows.filter(row => row.id !== entry.id);
  if (removed) return next;
  const time = Date.parse(entry.occurred_at);
  const index = next.findIndex(row => {
    const other = Date.parse(row.occurred_at);
    return other < time || (other === time && row.id < entry.id);
  });
  next.splice(index === -1 ? next.length : index, 0, entry);
  return next;
}

export function partnerNames(rows: Entry[]) {
  const names = new Map<string, string>();
  for (const { partner_name } of rows) {
    const name = partner_name?.trim();
    if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
  }
  return Array.from(names.values());
}
