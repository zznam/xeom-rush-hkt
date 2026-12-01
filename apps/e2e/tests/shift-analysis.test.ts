import { expect, test } from '@playwright/test';
import {
  analysisPeriods,
  assessGoal,
  calibrateGoal,
  coachingNotes,
  explainChange,
  incomePattern,
  periodStats,
  planEarnings,
  referenceShifts,
  shiftStreak,
  unusualResults,
} from '../../client/src/game/shift-analysis';
import type { ShiftRecord } from '../../client/src/game/shift-notebook';

const shift = (n: number, overrides: Partial<ShiftRecord> = {}): ShiftRecord => ({
  id: `shift-${n}`,
  endedAt: n,
  mode: 'career',
  score: n * 100,
  deliveries: n,
  cleanTrips: n,
  distance: n * 100,
  fines: 0,
  ...overrides,
});

test('separates game modes, adjacent Vietnam calendar periods and future entries', () => {
  const now = Date.parse('2026-11-30T17:00:00Z'); // Dec 1, 00:00 in HCMC
  const start = Date.parse('2026-11-24T17:00:00Z');
  const shifts = [
    shift(1, { endedAt: start - 1 }),
    shift(2, { endedAt: start }),
    shift(3, { endedAt: now }),
    shift(4, { endedAt: start, mode: 'friends' }),
    shift(5, { endedAt: now + 1 }),
    shift(6, { endedAt: start - 7 * 86_400_000 - 1 }),
  ];
  const week = analysisPeriods(shifts, 'career', 'week', now);
  expect(week.current.map((s) => s.id)).toEqual(['shift-3', 'shift-2']);
  expect(week.previous.map((s) => s.id)).toEqual(['shift-1']);
  const recent = analysisPeriods(
    Array.from({ length: 11 }, (_, i) => shift(i + 1)),
    'career',
    'five',
    now,
  );
  expect(recent.current.map((s) => s.endedAt)).toEqual([11, 10, 9, 8, 7]);
  expect(recent.previous.map((s) => s.endedAt)).toEqual([6, 5, 4, 3, 2]);
});

test('weights operating ratios and attributes period changes without double counting fines', () => {
  const recent = [shift(0, { distance: 800 }), shift(4, { fines: 100, cleanTrips: 3 })];
  const summary = periodStats(recent);
  expect(summary.perKm).toBeCloseTo(400 / 1.2);
  expect(summary.fineShare).toBe(0.2);
  expect(summary.idleShare).toBeCloseTo(2 / 3);
  expect(summary.cleanRate).toBe(0.75);
  expect(coachingNotes(summary).map((n) => n.topic)).toEqual(['idle', 'fines', 'clean']);
  const earlier = periodStats([shift(2, { score: 80 }), shift(1, { score: 30 })]);
  const change = explainChange(summary, earlier)!;
  expect(change.volume + change.yield).toBeCloseTo(summary.perShift! - earlier.perShift!);
  expect(explainChange(summary, periodStats([shift(0)]))).toBeNull();
  expect(periodStats([]).perShift).toBeNull();
  expect(coachingNotes(periodStats([shift(0)]))).toEqual([]);
});

test('distinguishes trend, consistency and outliers from a spike or a flat history', () => {
  const series = [shift(5), shift(4), shift(3), shift(2), shift(1)];
  const pattern = incomePattern(series)!;
  expect(pattern).toEqual({ slope: 100, estimate: 600, lowerQuartile: 200, upperQuartile: 400 });
  expect(incomePattern(series.slice(0, 2))).toBeNull();
  const spike = [shift(3, { score: 100000, fines: 100 }), shift(3), shift(3), shift(3), shift(3)];
  expect(unusualResults(spike).map((a) => a.metric)).toEqual(['score', 'fines']);
  expect(incomePattern(spike)?.slope).toBe(0);
  expect(unusualResults(series)).toEqual([]);
  expect(unusualResults([shift(9), shift(1)])).toEqual([]);
});

test('backtests goals, calibrates ties, traces streaks and estimates multi-shift budgets', () => {
  const shifts = [4, 4, 1, 5, 5, 5].map((n) => shift(n));
  expect(assessGoal(shifts, { metric: 'deliveries', target: 4 })).toEqual({
    hits: 5,
    typicalGap: 3,
    streak: { current: 2, longest: 3 },
  });
  expect(calibrateGoal(shifts, 'deliveries', 0.75)).toEqual({ target: 4, hits: 5 });
  expect(calibrateGoal([shift(0)], 'deliveries', 1)).toEqual({ target: 0, hits: 1 });
  expect(shiftStreak([], () => true)).toEqual({ current: 0, longest: 0 });
  expect(planEarnings(shifts, 1000)).toEqual({ count: 3, distance: 1350 });
  expect(planEarnings(shifts, 0)).toBeNull();
  expect(planEarnings([shift(0)], 100)).toBeNull();
});

test('benchmarks preserve safety and distance tradeoffs while excluding dominated or empty shifts', () => {
  const efficient = shift(3, { distance: 120 });
  const far = shift(2, { distance: 200 });
  const highIncome = shift(5, { distance: 240, cleanTrips: 3 });
  const empty = shift(0);
  expect(referenceShifts([far, efficient, highIncome, empty])).toEqual([efficient, highIncome]);
});

test('driver can drill into a saved cohort, adjust goals and select a benchmark', async ({ page }) => {
  await page.goto('/');
  const records = [1, 2, 3, 4, 5, 6].map((n) => shift(n));
  records.push(shift(7, { mode: 'sandbox', score: 99000 }));
  await page.evaluate((shifts) => {
    localStorage.setItem('xeom:tutorial', 'done');
    localStorage.setItem('xeom:shift-history', JSON.stringify({ version: 1, shifts }));
    localStorage.setItem('xeom:shift-goal', JSON.stringify({ metric: 'deliveries', target: 4 }));
  }, records);
  await page.locator('#username').fill('AnalysisDriver');
  await page.locator('button[type="submit"]').click();
  await page.getByRole('button', { name: 'Hồ sơ', exact: true }).click();
  const panel = page.locator('details.shift-analysis');
  await panel.locator(':scope > summary').click();
  await panel.getByLabel('Chế độ phân tích').selectOption('career');
  await expect(panel.getByText('5 ca trong kỳ', { exact: false })).toBeVisible();
  await panel.getByText('So với kỳ liền trước', { exact: true }).click();
  await expect(panel.getByText('5 ca kỳ này · 1 ca kỳ trước trong nhật ký.')).toBeVisible();
  await panel.getByText('Mô phỏng mục tiêu và kế hoạch thu nhập', { exact: true }).click();
  await expect(panel.getByText('3/5 ca đã đạt.', { exact: false }).first()).toBeVisible();
  await panel.getByLabel('Chỉ số mô phỏng').selectOption('score');
  await panel.getByLabel('Tỷ lệ ca muốn đạt').selectOption('0.5');
  await expect(panel.getByText('Mức mục tiêu gợi ý: 400 · 3/5 ca đã đạt.')).toBeVisible();
  await panel.getByLabel('Tổng thu nhập muốn tích lũy (đ)').fill('801');
  await expect(panel.getByText('cần khoảng 3 ca và 1.200m', { exact: false })).toBeVisible();
  await panel.getByText('Đối chiếu hai ca và tìm ca mẫu', { exact: true }).click();
  await panel.getByRole('button', { name: /^Ca 3 ·/ }).click();
  await expect(panel.getByLabel('Ca làm mốc')).toHaveValue('shift-4');
  await expect(panel.getByLabel('Ca cần xem')).toHaveValue('shift-6');
  await panel.getByLabel('Chế độ phân tích').selectOption('friends');
  await expect(panel.getByText('Chưa có ca đã lưu cho chế độ và kỳ này.')).toBeVisible();
});
