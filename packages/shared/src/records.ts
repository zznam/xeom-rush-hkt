/** Shift stats compared for personal records. */
export interface ShiftStats {
  score: number;
  deliveries: number;
  cleanTrips: number;
  distance: number;
}

export interface PersonalRecords extends ShiftStats {
  /** Shifts the records were drawn from. */
  shifts: number;
}

/** The best value of each stat across shifts, or null when there are none. Invalid values count as 0. */
export function personalRecords(shifts: readonly ShiftStats[]): PersonalRecords | null {
  if (!shifts.length) return null;
  const best = (pick: (shift: ShiftStats) => number) =>
    Math.max(
      ...shifts.map((shift) => {
        const value = pick(shift);
        return Number.isFinite(value) && value > 0 ? value : 0;
      }),
    );
  return {
    score: best((s) => s.score),
    deliveries: best((s) => s.deliveries),
    cleanTrips: best((s) => s.cleanTrips),
    distance: best((s) => s.distance),
    shifts: shifts.length,
  };
}
