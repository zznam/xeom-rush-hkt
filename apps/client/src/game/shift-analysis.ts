import type { GoalMetric, ShiftGoal, ShiftMode, ShiftRecord } from './shift-notebook';

export type AnalysisPeriod = 'five' | 'week' | 'month';
const DAY_MS = 86_400_000;

/** Newest first. Calendar periods start at midnight in Ho Chi Minh City (UTC+7). */
export function analysisPeriods(shifts: ShiftRecord[], mode: ShiftMode, period: AnalysisPeriod, now: number) {
  const sameMode = shifts.filter((s) => s.mode === mode && s.endedAt <= now).sort((a, b) => b.endedAt - a.endedAt);
  if (period === 'five') return { current: sameMode.slice(0, 5), previous: sameMode.slice(5, 10) };
  const length = (period === 'week' ? 7 : 30) * DAY_MS;
  const offset = 7 * 3_600_000;
  const tomorrow = Math.floor((now + offset) / DAY_MS + 1) * DAY_MS - offset;
  const start = tomorrow - length;
  return {
    current: sameMode.filter((s) => s.endedAt >= start),
    previous: sameMode.filter((s) => s.endedAt >= start - length && s.endedAt < start),
  };
}

function quantile(values: number[], fraction: number) {
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * fraction;
  const lower = Math.floor(position);
  return sorted[lower] + (sorted[Math.ceil(position)] - sorted[lower]) * (position - lower);
}

function ratio(value: number, total: number) {
  return total > 0 ? value / total : null;
}

export function periodStats(shifts: ShiftRecord[]) {
  const total = { score: 0, deliveries: 0, cleanTrips: 0, distance: 0, fines: 0, idleDistance: 0, fined: 0 };
  for (const shift of shifts) {
    total.score += shift.score;
    total.deliveries += shift.deliveries;
    total.cleanTrips += Math.min(shift.cleanTrips, shift.deliveries);
    total.distance += shift.distance;
    total.fines += shift.fines;
    if (shift.deliveries === 0) total.idleDistance += shift.distance;
    if (shift.fines > 0) total.fined++;
  }
  return {
    ...total,
    perShift: ratio(total.score, shifts.length),
    perTrip: ratio(total.score, total.deliveries),
    tripsPerShift: ratio(total.deliveries, shifts.length),
    perKm: ratio(1000 * total.score, total.distance),
    cleanRate: ratio(total.cleanTrips, total.deliveries),
    fineShare: ratio(total.fines, total.score + total.fines),
    idleShare: ratio(total.idleDistance, total.distance),
  };
}

type PeriodStats = ReturnType<typeof periodStats>;

/** Symmetric volume / yield attribution reconstructs the exact change in mean score per shift. */
export function explainChange(current: PeriodStats, previous: PeriodStats) {
  if (current.perTrip === null || previous.perTrip === null) return null;
  const a = current.tripsPerShift!;
  const b = previous.tripsPerShift!;
  return {
    volume: ((a - b) * (current.perTrip + previous.perTrip)) / 2,
    yield: ((current.perTrip - previous.perTrip) * (a + b)) / 2,
  };
}

export function incomePattern(newestFirst: ShiftRecord[]) {
  if (newestFirst.length < 3) return null;
  const values = newestFirst.map((s) => s.score).reverse();
  const slopes: number[] = [];
  for (let later = 1; later < values.length; later++)
    for (let earlier = 0; earlier < later; earlier++)
      slopes.push((values[later] - values[earlier]) / (later - earlier));
  const slope = quantile(slopes, 0.5);
  const intercept = quantile(
    values.map((v, i) => v - slope * i),
    0.5,
  );
  return {
    slope,
    estimate: Math.max(0, intercept + values.length * slope),
    lowerQuartile: quantile(values, 0.25),
    upperQuartile: quantile(values, 0.75),
  };
}

/** Judge the latest result against the earlier shifts only. With zero MAD, use the observed range. */
export function unusualResults(newestFirst: ShiftRecord[]) {
  if (newestFirst.length < 5) return [];
  const [latest, ...baseline] = newestFirst;
  return (['score', 'fines', 'distance'] as const).flatMap((metric) => {
    const samples = baseline.map((s) => s[metric]);
    const typical = quantile(samples, 0.5);
    const difference = latest[metric] - typical;
    const mad = quantile(
      samples.map((v) => Math.abs(v - typical)),
      0.5,
    );
    const unusual =
      mad > 0
        ? Math.abs(difference) > 3 * 1.4826 * mad
        : latest[metric] < Math.min(...samples) || latest[metric] > Math.max(...samples);
    return unusual ? [{ metric, difference, typical }] : [];
  });
}

export function shiftStreak(shifts: ShiftRecord[], matches: (shift: ShiftRecord) => boolean) {
  let current = 0;
  let longest = 0;
  let run = 0;
  for (const [i, shift] of shifts.entries()) {
    if (matches(shift)) {
      run++;
      if (current === i) current++;
      longest = Math.max(longest, run);
    } else run = 0;
  }
  return { current, longest };
}

export function assessGoal(shifts: ShiftRecord[], goal: ShiftGoal) {
  const gaps = shifts.map((s) => Math.max(0, goal.target - s[goal.metric]));
  const missed = gaps.filter((gap) => gap > 0);
  return {
    hits: shifts.length - missed.length,
    typicalGap: missed.length > 0 ? quantile(missed, 0.5) : 0,
    streak: shiftStreak(shifts, (s) => s[goal.metric] >= goal.target),
  };
}

/** Largest observed integer goal reached by at least the requested share of shifts. */
export function calibrateGoal(shifts: ShiftRecord[], metric: GoalMetric, share: number) {
  if (!shifts.length || !(share > 0 && share <= 1)) return null;
  const sorted = shifts.map((s) => s[metric]).sort((a, b) => b - a);
  const target = Math.floor(sorted[Math.ceil(sorted.length * share) - 1]);
  return { target, hits: sorted.filter((v) => v >= target).length };
}

export function planEarnings(shifts: ShiftRecord[], target: number) {
  if (!Number.isSafeInteger(target) || target <= 0 || !shifts.length) return null;
  const typical = quantile(
    shifts.map((s) => s.score),
    0.5,
  );
  if (typical <= 0) return null;
  const count = Math.ceil(target / typical);
  return {
    count,
    distance:
      count *
      quantile(
        shifts.map((s) => s.distance),
        0.5,
      ),
  };
}

/** Profitable, completed shifts undominated on income, clean-trip rate and distance. */
export function referenceShifts(shifts: ShiftRecord[]) {
  const records = shifts.filter((s) => s.deliveries > 0 && s.score > 0 && s.distance > 0);
  const clean = (s: ShiftRecord) => Math.min(1, s.cleanTrips / s.deliveries);
  return records.filter(
    (candidate) =>
      !records.some(
        (other) =>
          other.score >= candidate.score &&
          clean(other) >= clean(candidate) &&
          other.distance <= candidate.distance &&
          (other.score > candidate.score || clean(other) > clean(candidate) || other.distance < candidate.distance),
      ),
  );
}

export function coachingNotes(stats: PeriodStats) {
  const notes: { topic: 'idle' | 'fines' | 'clean'; share: number }[] = [];
  if (stats.idleShare !== null && stats.idleShare > 0) notes.push({ topic: 'idle', share: stats.idleShare });
  if (stats.fineShare !== null && stats.fineShare > 0) notes.push({ topic: 'fines', share: stats.fineShare });
  if (stats.cleanRate !== null && stats.cleanRate < 1) notes.push({ topic: 'clean', share: 1 - stats.cleanRate });
  return notes;
}
