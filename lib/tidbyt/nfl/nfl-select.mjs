const day = (d) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(d));
const favorites = new Set(["DET", "NYG"]);
const favorite = (e) =>
  e.competitions?.[0]?.competitors?.some((c) =>
    favorites.has(c.team?.abbreviation),
  );
const active = (e) => e.status?.type?.state === "in";
const future = (e) => e.status?.type?.state === "pre";
const order = (a, b) =>
  Date.parse(a.date) - Date.parse(b.date) ||
  String(a.id).localeCompare(String(b.id));
export function chooseGames(events, now = new Date()) {
  const all = events
    .filter((e) => e.competitions?.[0]?.competitors?.length === 2)
    .sort(order);
  const today = day(now),
    todays = all.filter((e) => day(e.date) === today),
    live = all.filter(active);
  const giants = live.filter((e) =>
    e.competitions[0].competitors.some((c) => c.team?.abbreviation === "NYG"),
  );
  if (giants.length) return giants;
  if (live.length === 1) return live;
  if (live.length > 1) return live;
  if (todays.length === 1) return todays;
  if (todays.length > 1) {
    const f = todays.filter(favorite);
    if (f.length) return f;
    const upcoming = todays.filter(future);
    return upcoming.length ? [upcoming[0]] : [todays.at(-1)];
  }
  const f = all.filter(favorite);
  return f.length ? f : all.length ? [all.find(future) || all.at(-1)] : [];
}
