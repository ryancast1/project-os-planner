// Seat order and empirical ages match the 2026 draft app's odds simulator.
const ages = [
  64,66,67,71,74,74,75,75,75,75,75,76,76,76,76,76,78,78,78,78,78,79,79,
  80,80,80,81,81,81,81,81,82,82,83,83,84,84,84,84,85,86,86,86,86,86,
  87,87,87,88,88,88,88,88,88,88,89,89,90,90,90,90,90,90,90,90,90,
  91,91,91,91,92,92,92,92,92,92,92,92,93,93,93,94,94,94,94,94,94,
  95,95,95,95,95,95,95,96,96,96,97,97,98,98,98,99,99,99,99,100,100,103,
];
const dailyChance = 0.0425;
const day = 86_400_000;
const meanDelay = day / 2;
const cutoff = Date.parse("2027-01-01T00:00:00-05:00");
const finalWeek = 7;

export type Score = { name: string; deaths: number; total: number };
export type Board = { scores: Score[]; reportedDays: string[] };

// Last verified standings for starting the TV without a connection.
export const dec29: Board = {
  scores: [
    { name: "Scoot", deaths: 3, total: 257 },
    { name: "Brian", deaths: 4, total: 359 },
    { name: "Stephan", deaths: 4, total: 346 },
    { name: "Bee", deaths: 4, total: 356 },
    { name: "Ryan", deaths: 3, total: 262 },
    { name: "Thomas", deaths: 2, total: 179 },
  ],
  reportedDays: [], // No logged deaths in the final week.
};

export type Hit = { seat: number; celebrity: { age: number | null; died_at: string } };

export function scoreDraft(hits: Hit[]): Board {
  const scores = dec29.scores.map(({ name }) => ({ name, deaths: 0, total: 0 }));
  const reportedDays = new Set<string>();
  for (const { seat, celebrity } of hits) {
    // The draft stores the selected date at noon UTC, not a time of death.
    const date = celebrity.died_at.slice(0, 10);
    if (!date.startsWith("2026-")) continue;
    scores[seat - 1].deaths++;
    scores[seat - 1].total += celebrity.age ?? 87;
    if (date >= "2026-12-25") reportedDays.add(date);
  }
  return { scores, reportedDays: [...reportedDays].sort() };
}

// With equal counts, comparing total ages is equivalent to comparing averages.
function compare(a: Score, b: Score) {
  return b.deaths - a.deaths || a.total - b.total;
}

function share(scores: Score[]) {
  let tied = 1;
  for (let i = 1; i < scores.length; i++) {
    const difference = compare(scores[0], scores[i]);
    if (difference > 0) return 0;
    if (difference === 0) tied++;
  }
  return 1 / tied;
}

// Cache the leader's chance of winning conditional on k more deaths. Evaluate
// every possible single hit exactly. Use repeatable samples for rarer paths
// with multiple hits, so the odds don't jump from fresh random draws each minute.
export function modelFor(board: Board) {
  const standings = [...board.scores].sort(compare);
  const scores = standings.map(score => ({ ...score }));
  const wins = [share(scores), 0, ...Array(finalWeek - 1).fill(0)] as number[];
  for (const score of scores) {
    score.deaths++;
    for (const age of ages) {
      score.total += age;
      wins[1] += share(scores);
      score.total -= age;
    }
    score.deaths--;
  }
  wins[1] /= scores.length * ages.length;

  let seed = 2026;
  function index(length: number) {
    seed = seed * 16807 % 2147483647;
    return Math.floor(seed / 2147483647 * length);
  }
  const trials = 32_000;
  for (let trial = 0; trial < trials; trial++) {
    for (let i = 0; i < scores.length; i++) {
      scores[i].deaths = standings[i].deaths;
      scores[i].total = standings[i].total;
    }
    for (let k = 1; k <= finalWeek; k++) {
      const score = scores[index(scores.length)];
      score.deaths++;
      score.total += ages[index(ages.length)];
      if (k > 1) wins[k] += share(scores) / trials;
    }
  }
  return { standings, wins, reportedDays: board.reportedDays };
}

// Conditional on no report yet, a day's single possible hit could be in
// the future, or in the past with a still-pending exponential reporting delay.
export function remainingRisk(now: number, start: number) {
  const end = start + day;
  if (now <= start) return dailyChance;
  const future = Math.max(0, end - now);
  const pending = meanDelay * (Math.exp(-Math.max(0, now - end) / meanDelay)
    - Math.exp(-(now - start) / meanDelay));
  const unseen = dailyChance * (future + pending) / day;
  return unseen / (1 - dailyChance + unseen);
}

export function winPercent(model: ReturnType<typeof modelFor>, time: number) {
  const minute = Math.floor(time / 60_000) * 60_000;
  const counts = [1];
  // Combine independent daily chances, including earlier days' late reports.
  for (let daysBack = finalWeek; daysBack > 0; daysBack--) {
    const start = cutoff - daysBack * day;
    if (model.reportedDays.includes(new Date(start).toISOString().slice(0, 10))) continue;
    const p = remainingRisk(minute, start);
    counts.push(0);
    for (let k = counts.length - 1; k > 0; k--) {
      counts[k] = counts[k] * (1 - p) + counts[k - 1] * p;
    }
    counts[0] *= 1 - p;
  }
  return 100 * counts.reduce((sum, probability, k) => sum + probability * model.wins[k], 0);
}
