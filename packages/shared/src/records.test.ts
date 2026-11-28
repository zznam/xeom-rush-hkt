import { describe, expect, it } from 'vitest';
import { personalRecords } from './records';

describe('personalRecords', () => {
  it('takes the best of each stat independently', () => {
    expect(
      personalRecords([
        { score: 40000, deliveries: 5, cleanTrips: 5, distance: 1200 },
        { score: 65000, deliveries: 4, cleanTrips: 2, distance: 2400 },
        { score: 30000, deliveries: 7, cleanTrips: 3, distance: 900 },
      ]),
    ).toEqual({ score: 65000, deliveries: 7, cleanTrips: 5, distance: 2400, shifts: 3 });
  });

  it('returns null without shifts and ignores invalid values', () => {
    expect(personalRecords([])).toBeNull();
    expect(personalRecords([{ score: Number.NaN, deliveries: -2, cleanTrips: Infinity, distance: 10 }])).toEqual({
      score: 0,
      deliveries: 0,
      cleanTrips: 0,
      distance: 10,
      shifts: 1,
    });
  });
});
