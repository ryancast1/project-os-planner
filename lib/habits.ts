export const TRICH_START_ISO = "2026-01-04";
export const WEED_AUTOMATION_START_ISO = "2026-08-07";

type HabitLabel = { short_label: string | null; name: string };

export function findWeedHabitId(habits: (HabitLabel & { id: string })[]) {
  const habit = habits.find((h) => h.short_label?.trim().toUpperCase() === "W") ??
    habits.find((h) => /\bweed\b/i.test(h.name));
  return habit?.id ?? null;
}

export function isBuiltInHabit(h: HabitLabel) {
  const label = (h.short_label ?? "").trim().toUpperCase();
  const name = (h.name ?? "").trim();
  return (
    label === "W" ||
    label === "GYM" ||
    label === "RUN" ||
    /\bweed\b/i.test(name) ||
    /\bgym\b/i.test(name) ||
    /\brun(?:ning)?\b/i.test(name)
  );
}
