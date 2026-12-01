import { test, expect } from '@playwright/test';
import {
  assess,
  blankLayout,
  corridor,
  dayKey,
  editLayout,
  layoutCost,
  makeBoard,
  runWindow,
  type Demand,
  type Layout,
  type Window,
} from '../../client/src/game/transit-puzzle';
import { applyMove, freshTransit } from '../../client/src/game/transit-puzzle-store';

const demand = (from: number, to: number, extras: Partial<Demand> = {}): Demand => ({
  from,
  to,
  count: 1,
  accessible: false,
  limit: 90,
  ...extras,
});
const period = (...demands: Demand[]): Window => ({ demands, works: null, rain: false });
function benchmark() {
  const p = blankLayout();
  p.lines[0].stops = [0, 1, 2, 3, 4];
  p.lines[1].stops = [5, 3, 6, 7];
  p.lines[0].vehicles = p.lines[1].vehicles = 2;
  p.hubs = [3];
  p.ramps = [1, 2, 4, 6, 7];
  return p;
}

test('Vietnam midnight changes the deterministic daily brief, with affordable and solvable service goals', () => {
  expect(dayKey(Date.parse('2026-12-01T16:59:59Z'))).toBe('2026-12-01');
  expect(dayKey(Date.parse('2026-12-01T17:00:00Z'))).toBe('2026-12-02');
  const p = benchmark();
  for (let i = 0; i < 40; i++) {
    const day = dayKey(Date.UTC(2026, 0, 1) + i * 86400000);
    const board = makeBoard(day);
    expect(makeBoard(day)).toEqual(board);
    expect(assess(board, p).win, day).toBeTruthy();
  }
  expect(makeBoard('2026-12-02')).not.toEqual(makeBoard('2026-12-01'));
});

test('expresses skip boarding and dwell, still need every corridor, and loops and reversals respect direction', () => {
  let p = blankLayout();
  p.lines[0].stops = [0, 1, 2];
  const clear = period(demand(0, 2)),
    regular = runWindow(p, clear).flows[0].time;
  p = editLayout(p, { type: 'express', line: 0, station: 1 });
  p = editLayout(p, { type: 'oneWay', line: 0 });
  expect(runWindow(p, clear).flows[0].time).toBe(regular - 1);
  expect(runWindow(p, period(demand(1, 2))).flows[0].miss.connection).toBe(1);
  expect(runWindow(p, { ...clear, works: corridor(0, 1) }).served).toBe(0);
  expect(runWindow(p, period(demand(2, 0))).served).toBe(0);
  expect(runWindow(editLayout(p, { type: 'reverse', line: 0 }), period(demand(2, 0))).served).toBe(1);
  expect(runWindow(editLayout(p, { type: 'loop', line: 0 }), period(demand(2, 0))).served).toBe(1);
  p = editLayout(p, { type: 'remove', line: 0, station: 0 });
  expect(p.lines[0].skip).toBeNull();
});

test('transfer hubs, step-free transfers, deadlines, and crossing penalties change feasibility', () => {
  let p = blankLayout();
  p.lines[0].stops = [0, 2];
  p.lines[1].stops = [2, 5];
  const trip = period(demand(0, 5, { accessible: true }));
  expect(runWindow(p, trip).flows[0].miss.connection).toBe(1);
  p = editLayout(p, { type: 'hub', station: 2 });
  expect(runWindow(p, trip).flows[0].miss.access).toBe(1);
  p = editLayout(p, { type: 'ramp', station: 2 });
  expect(runWindow(p, trip).flows[0].route.map((r) => r.line)).toEqual([0, 1]);
  const crossing = period(demand(3, 4));
  p.lines[2].stops = [3, 4];
  const normal = runWindow(p, crossing).flows[0].time;
  expect(runWindow(p, { ...crossing, rain: true }).flows[0].time).toBe(normal + 2);
  expect(runWindow(p, period(demand(3, 4, { limit: normal - 1 }))).flows[0].miss.late).toBe(1);
});

test('passenger groups compete for directional seats, can take alternate available lines, and share track costs', () => {
  let p = blankLayout();
  p.lines[0].stops = [0, 1, 2];
  p.ramps = [1, 2];
  const requests = period(demand(0, 2, { count: 4 }), demand(1, 2, { count: 4, accessible: true }));
  expect(runWindow(p, requests).flows.map((f) => f.served)).toEqual([2, 2]);
  p = editLayout(p, { type: 'policy', policy: 'essential' });
  const urgent = runWindow(p, requests);
  expect(urgent.flows.map((f) => f.served)).toEqual([0, 4]);
  expect(urgent.loads[0]).toMatchObject({ track: '0:1>2', used: 4, capacity: 4 });
  expect(urgent.flows[0].miss.full).toBe(4);
  const firstCost = layoutCost(p);
  p.lines[1].stops = [0, 1, 2];
  expect(layoutCost(p).construction).toBe(firstCost.construction);
  expect(layoutCost(p).service - firstCost.service).toBe(4);
  expect(runWindow(p, requests).served).toBe(8);
  const both = runWindow(p, period(demand(0, 2, { count: 8 }), demand(2, 0, { count: 8 })));
  expect(both.served).toBe(16);
});

test('undo, redo, grade, reset and best restoration retain distinct days and refuse an over-budget plan', () => {
  const original = freshTransit('2026-12-02');
  let s = { ...original, plan: benchmark() };
  s = applyMove(s, { type: 'submit' });
  expect(s.last?.win).toBeTruthy();
  const best = s.best!;
  s = applyMove(s, { type: 'reset' });
  expect(s.plan.lines[0].stops).toHaveLength(0);
  s = applyMove(s, { type: 'undo' });
  expect(s.plan).toEqual(best.plan);
  s = applyMove(s, { type: 'redo' });
  expect(s.plan).toEqual(blankLayout());
  s = applyMove(s, { type: 'restore' });
  expect(s.plan).toEqual(best.plan);
  expect(s.attempts).toBe(1);
  const costly = benchmark();
  costly.lines[2] = { stops: [0, 7, 1, 6, 2, 4, 5, 3], vehicles: 3, oneWay: false, loop: true, skip: null };
  expect(layoutCost(costly).total).toBeGreaterThan(makeBoard(s.day).budget);
  expect(() => applyMove({ ...s, plan: costly }, { type: 'submit' })).toThrow(/ngân sách/);
  expect(freshTransit('2026-12-03').best).toBeNull();
});

test('the phone puzzle builds a line, grades service, restores a record and revisits saved daily designs', async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 375, height: 700 });
  await page.addInitScript(() => localStorage.setItem('xeom:tutorial', 'done'));
  async function open() {
    await page.goto('/');
    await page.locator('#username').fill('TransitBuilder');
    await page.locator('button[type="submit"]').click();
    await page.getByRole('button', { name: 'Hồ sơ', exact: true }).click();
    await page.getByRole('button', { name: 'Khám phá', exact: true }).click();
    await page.getByRole('button', { name: 'Mạng lưới', exact: true }).click();
  }
  await open();
  const studio = page.getByRole('region', { name: 'Mạng lưới giao thông' });
  const day = studio.getByLabel('Ngày thử thách');
  const current = await day.inputValue(),
    d = makeBoard(current).windows[0].demands[0];
  const stop = studio.getByLabel('Trạm đang chọn'),
    connect = studio.getByRole('button', { name: 'Nối trạm đã chọn' });
  for (const id of [d.from, d.to]) {
    await stop.selectOption(String(id));
    await connect.focus();
    await page.keyboard.press('Enter');
    await expect(connect).toBeDisabled();
  }
  const grade = studio.getByRole('button', { name: 'Chấm cả ngày' });
  await grade.click();
  await expect(studio.getByText('Kỷ lục ngày', { exact: false })).toBeVisible();
  await studio.getByLabel('Khung giờ').selectOption('1');
  await expect(studio.getByText(/Thi công · đóng đoạn/)).toBeVisible();
  await studio.getByLabel('Khung giờ').selectOption('2');
  await expect(studio.getByText(/Mưa · mỗi lần qua sông/)).toBeVisible();
  await studio.getByRole('button', { name: 'Dựng lại từ đầu' }).click();
  await expect(grade).toBeDisabled();
  await studio.getByRole('button', { name: 'Khôi phục phương án kỷ lục' }).click();
  await expect(grade).toBeEnabled();
  const previous = await day.locator('option').nth(1).innerText();
  await day.selectOption(previous);
  await expect(grade).toBeDisabled();
  await day.selectOption(current);
  await expect(grade).toBeEnabled();
  const over = await studio.evaluate((el) =>
    [...el.querySelectorAll('button,select,canvas')].some((c) => c.getBoundingClientRect().right > innerWidth),
  );
  expect(over).toBe(false);
  await open();
  await expect(studio.getByText(/1 lần nộp/)).toBeVisible();
});

test('conflicting edits from browser tabs cannot overwrite the same daily plan', async ({ page, context }) => {
  const other = await context.newPage();
  await Promise.all([page.goto('/'), other.goto('/')]);
  const modulePath = '/src/game/transit-puzzle-store.ts',
    key = '2026-01-11';
  const change = (tab: typeof page, station: number) =>
    tab.evaluate(
      async ({ modulePath, day, station }) => {
        const { transitTransaction } = await import(modulePath);
        try {
          await transitTransaction(day, { revision: 0, move: { type: 'append', line: 0, station } });
          return true;
        } catch {
          return false;
        }
      },
      { modulePath, day: key, station },
    );
  const results = await Promise.all([change(page, 0), change(other, 1)]);
  expect(results.sort()).toEqual([false, true]);
  const saved: { revision: number; plan: Layout } = await page.evaluate(
    async ({ modulePath, day }) => (await import(modulePath)).transitTransaction(day),
    { modulePath, day: key },
  );
  expect(saved.revision).toBe(1);
  expect(saved.plan.lines[0].stops).toHaveLength(1);
});

test('a future daily-save schema blocks reads and edits without overwriting its data or another day', async ({
  page,
}) => {
  await page.goto('/');
  const observed = await page.evaluate(async (path) => {
    const { transitTransaction } = await import(path);
    const day = '2026-03-05';
    await transitTransaction(day);
    const raw = { version: 2, day, revision: 7, unknownData: 'preserve' };
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('xeom-transit-puzzle', 1);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    try {
      const tx = db.transaction('days', 'readwrite');
      tx.objectStore('days').put(raw, day);
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
      const errors = [];
      for (const args of [[], [{ revision: 7, move: { type: 'reset' } }]]) {
        try {
          await transitTransaction(day, ...args);
        } catch (e) {
          errors.push((e as Error).message);
        }
      }
      const saved = await new Promise<unknown>((resolve, reject) => {
        const r = db.transaction('days').objectStore('days').get(day);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      return { errors, saved, otherRevision: (await transitTransaction('2026-03-06')).revision };
    } finally {
      db.close();
    }
  }, '/src/game/transit-puzzle-store.ts');
  expect(observed).toEqual({
    errors: ['Bản lưu chưa tương thích.', 'Bản lưu chưa tương thích.'],
    saved: { version: 2, day: '2026-03-05', revision: 7, unknownData: 'preserve' },
    otherRevision: 0,
  });
});
