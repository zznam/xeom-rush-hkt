import { describe, expect, it } from 'vitest';
import { formatShiftShare } from './share';

describe('formatShiftShare', () => {
  it('summarises earnings, deliveries and safe trips with a play link', () => {
    expect(formatShiftShare({ score: 45000, deliveries: 6, cleanTrips: 4 }, 'https://xeom.example/')).toBe(
      '🛵 Xe Ôm Rush: 45.000đ · 6 chuyến · 4 chuyến an toàn\nChạy thử một ca ở Sài Gòn: https://xeom.example/',
    );
  });

  it('marks sandbox rounds and omits unknown safe trips', () => {
    expect(formatShiftShare({ score: 1200, deliveries: 1, sandbox: true }, 'https://x.test')).toBe(
      '🛵 Xe Ôm Rush: 1.200đ · 1 chuyến (chơi thử)\nChạy thử một ca ở Sài Gòn: https://x.test',
    );
  });

  it('never shows negative or fractional numbers', () => {
    expect(formatShiftShare({ score: -500, deliveries: 2.7, cleanTrips: -1 }, 'u')).toContain(
      '0đ · 2 chuyến · 0 chuyến an toàn',
    );
  });
});
