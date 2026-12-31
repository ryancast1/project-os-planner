// 2026 death_draft_picks joined to celebrities and players, in died_at order.
// Keep the recorded scoring ages and pair each pick with a verified local photo.
// Source links and licenses are in public/new-years/memoriam/credits.txt.
export const portraits = [
  { name: "Robert Duvall", age: 95, player: "Stephan", pick: 3, keeper: true },
  { name: "Jesse Jackson", age: 84, player: "Stephan", pick: 105 },
  { name: "Lou Holtz", age: 88, player: "Scoot", pick: 49, cropY: 25 },
  { name: "Chuck Norris", age: 85, player: "Brian", pick: 86 },
  { name: "Robert Mueller", age: 81, player: "Bee", pick: 190 },
  { name: "Ted Turner", age: 87, player: "Stephan", pick: 63, cropY: 12 },
  { name: "Barney Frank", age: 85, player: "Scoot", pick: 85, cropY: 12 },
  { name: "Alan Greenspan", age: 99, player: "Ryan", pick: 5, keeper: true },
  { name: "Clive Davis", age: 93, player: "Thomas", pick: 18, cropY: 25 },
  { name: "Dolly Parton", age: 80, player: "Stephan", pick: 183 },
  { name: "Gloria Steinem", age: 91, player: "Brian", pick: 44 },
  { name: "Dennis Hastert", age: 83, player: "Ryan", pick: 119, cropY: 30 },
  { name: "Mike Ditka", age: 86, player: "Thomas", pick: 78 },
  { name: "Patrick Stewart", age: 85, player: "Bee", pick: 100, cropY: 12 },
  { name: "Mike Love", age: 84, player: "Scoot", pick: 121 },
  { name: "Warren Buffett", age: 95, player: "Bee", pick: 16 },
  { name: "Michael Caine", age: 92, player: "Brian", pick: 26, cropY: 25 },
  { name: "Don McLean", age: 80, player: "Ryan", pick: 179, cropY: 60 },
  { name: "Frankie Valli", age: 91, player: "Brian", pick: 32 },
  { name: "Clint Eastwood", age: 95, player: "Bee", pick: 10 },
];

export function pickLabel(person: (typeof portraits)[number]) {
  return person.keeper ? `${person.player}'s Keeper` : `No. ${person.pick} overall`;
}

export function photoPath(name: string) {
  return "/new-years/memoriam/" + name.toLowerCase().replaceAll(" ", "-") + ".webp";
}

const opening = 4000;
export const portraitTime = 7000;
export const memorialDuration = opening + portraits.length * portraitTime;

export type Slide = "preload" | "opening" | number;

// Absolute boundaries let the display catch up immediately after sleep.
export function memorialAt(now: number, start?: number): { slide: Slide; nextIn: number } | null {
  if (start === undefined) return null;
  const ms = now - start;
  if (ms < 0) return { slide: "preload", nextIn: -ms };
  if (ms < opening) return { slide: "opening", nextIn: opening - ms };
  if (ms >= memorialDuration) return null;
  const offset = ms - opening;
  return { slide: Math.floor(offset / portraitTime), nextIn: portraitTime - offset % portraitTime };
}
